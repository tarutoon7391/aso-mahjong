// 局の進行。通信を知らない純粋ロジック（Socket.io・タイマー・Math.random・Date.now は使わない）。
//
//   createGame(seed, options)        対局を作り、最初の局を配る（options.characters で席ごとのキャラを指定）
//   legalActions(state, seat)        その席が今できる操作の一覧
//   applyAction(state, seat, action) 操作を適用し { state, events } を返す（state は同じオブジェクトを更新する）
//   nextRound(state)                 局の結果表示のあと次の局へ進める
//
// フェーズ:
//   START     局開始時の能力の受付（変成・オールイン）
//   TURN      手番の人の操作待ち（能力使用 → 打牌／ツモ／リーチ／カン）
//   COUNTER   能力宣言への打ち消しの受付（options.counter が true の卓だけ）
//   ARRANGE   山の並べ替えの入力待ち
//   CALL      打牌への鳴き・ロンの受付
//   REACTION  ロン宣言への、放銃側の能力の受付
//   ROUND_END / GAME_END
//
// 能力の中身はここには書かない。abilities/ のデータとフック（hooks.js）を決まったタイミングで呼ぶだけ。
import { createRng, int } from './rng.js';
import { kindIndex, sortTiles, doraOf, toCounts } from './tiles.js';
import { buildWall } from './wall.js';
import { waits as calcWaits } from './shanten.js';
import { evaluateHand } from './yaku.js';
import { calcPayments, limitName } from './score.js';
import { expandWild } from './wild.js';
import { ABILITIES, abilitiesOf, SKILL_USES_PER_ROUND } from './abilities/index.js';
import { pub } from './abilities/api.js';
import { runHooks, isSilenced, tickTimed, freshRoundEffects } from './hooks.js';

// counter: 打ち消し（他人の固有技を、自分の固有技1回ぶんを使って無効にする）。いったん無しにしている。
const DEFAULTS = { startScore: 25000, rounds: 4, characters: [null, null, null, null], counter: false };

export function createGame(seed, options = {}) {
  const rng = createRng(seed);
  const opts = { ...DEFAULTS, ...options };
  const state = {
    seed,
    rng,
    options: opts,
    round: { wind: 27, number: 1, honba: 0, kyotaku: 0 },
    dealer: 0,
    turn: 0,
    phase: 'DEAL',
    wall: [],
    deadWall: null,
    doraRevealed: 1,
    kanCount: 0,
    anyCall: false,
    turnFlags: { rinshan: false },
    roundEffects: freshRoundEffects(),
    timed: [],
    reaction: null,
    startQueue: null,
    nextRoundPenalty: {}, // 次の局で固有技の回数が減る席（席 -> 減る回数）
    players: [0, 1, 2, 3].map((seat) => ({
      seat,
      score: opts.startScore,
      hand: [],
      drawn: null,
      melds: [],
      river: [],
      discardedKinds: [],
      riichi: false,
      doubleRiichi: false,
      ippatsu: false,
      riichiPending: false,
      tempFuriten: false,
      riichiFuriten: false,
      mustDiscardOnly: false,
      characterId: opts.characters[seat] || null,
      usesLeft: 0, // この局に固有技を使える残り回数
      ultimateUsed: false,
      usedThisTurn: false,
      usesThisRound: {},
      statuses: [],
    })),
    pending: null,
    result: null,
    log: [],
    roundsPlayed: 0,
  };
  state.dealer = int(rng, 4);
  state.firstDealer = state.dealer;
  startRound(state, []);
  return state;
}

// ---------- 参照用の小道具 ----------

const closedTiles = (p) => (p.drawn ? [...p.hand, p.drawn] : p.hand);
const seatWindOf = (state, seat) => 27 + ((seat - state.dealer + 4) % 4);
const isMenzen = (p) => p.melds.every((m) => m.type === 'ankan');
const orderFrom = (seat) => [1, 2, 3].map((i) => (seat + i) % 4);

function meldSets(p) {
  return p.melds.map((m) => {
    const kind = Math.min(...m.tiles.map((t) => kindIndex(t.kind)));
    if (m.type === 'chi') return { type: 'shun', kind, open: true };
    if (m.type === 'pon') return { type: 'ko', kind, open: true };
    return { type: 'kan', kind, open: m.type !== 'ankan' };
  });
}

// 対局中の全ての牌（136枚不変の確認用）
export function allTiles(state) {
  const dw = state.deadWall;
  const tiles = [...state.wall, ...dw.rinshan, ...dw.doraIndicators, ...dw.uraIndicators, ...dw.extra];
  for (const p of state.players) {
    tiles.push(...p.hand, ...p.river.map((r) => r.tile));
    if (p.drawn) tiles.push(p.drawn);
    for (const m of p.melds) tiles.push(...m.tiles);
  }
  return tiles;
}

export function doraKinds(state) {
  return state.deadWall.doraIndicators.slice(0, state.doraRevealed).map((t) => doraOf(kindIndex(t.kind)));
}

function uraKinds(state) {
  return state.deadWall.uraIndicators.slice(0, state.doraRevealed).map((t) => doraOf(kindIndex(t.kind)));
}

// その席の待ち牌（門前部分が 3n+1 枚のとき）。万能牌があれば全ての化け方を合わせる。
export function waitsOf(state, seat) {
  const p = state.players[seat];
  const set = new Set();
  for (const v of expandWild(p.hand)) {
    for (const k of calcWaits(toCounts(v.kinds), p.melds.length)) set.add(k);
  }
  return [...set].sort((a, b) => a - b);
}

// 切ったらテンパイになるか
function tenpaiAfterDiscard(p, tile) {
  const rest = closedTiles(p).filter((x) => x.id !== tile.id);
  return expandWild(rest).some((v) => calcWaits(toCounts(v.kinds), p.melds.length).length > 0);
}

// 和了したときの役・点数。winTile はロン牌（ツモなら null でツモ牌を使う）。和了れないなら null。
function evaluate(state, seat, winTile, { chankan = false } = {}) {
  const p = state.players[seat];
  const tsumo = winTile === null;
  const tile = tsumo ? p.drawn : winTile;
  if (!tile) return null;
  const closed = tsumo ? closedTiles(p) : [...p.hand, winTile];
  const winIndex = closed.indexOf(tile);
  const firstTurn = p.river.length === 0 && !state.anyCall;
  const allOwn = [...closed, ...p.melds.flatMap((m) => m.tiles)];
  const base = {
    melds: meldSets(p),
    tsumo,
    riichi: p.riichi,
    doubleRiichi: p.doubleRiichi,
    ippatsu: p.ippatsu,
    haitei: tsumo && state.wall.length === 0 && !state.turnFlags.rinshan,
    houtei: !tsumo && !chankan && state.wall.length === 0,
    rinshan: tsumo && state.turnFlags.rinshan,
    chankan,
    tenhou: tsumo && firstTurn && seat === state.dealer,
    chiihou: tsumo && firstTurn && seat !== state.dealer,
    seatWind: seatWindOf(state, seat),
    roundWind: state.round.wind,
    doraKinds: doraKinds(state),
    uraKinds: uraKinds(state),
    redCount: allOwn.filter((t) => t.red && !t.wild).length,
  };
  runHooks(state, 'modifyEvalCtx', { seat, eval: base });

  // 万能牌は全ての化け方を試して一番高いものを採る（ロン牌そのものは化けない）
  let best = null;
  for (const v of expandWild(closed, tsumo ? null : winTile)) {
    const r = evaluateHand({ ...base, closed: v.kinds, winKind: v.kinds[winIndex], wildKinds: v.wildKinds });
    if (r && (!best || r.base > best.base || (r.base === best.base && r.han > best.han))) best = r;
  }
  if (!best) return null;

  const check = runHooks(state, 'canWin', { seat, tsumo, tile, winKind: kindIndex(tile.kind), allowed: true });
  return check.allowed ? best : null;
}

function isFuriten(state, seat, waitKinds) {
  const p = state.players[seat];
  if (p.tempFuriten || p.riichiFuriten) return true;
  return waitKinds.some((k) => p.discardedKinds.includes(k));
}

function canRon(state, seat, tile, chankan) {
  const p = state.players[seat];
  if (p.drawn) return false;
  const w = waitsOf(state, seat);
  if (!w.includes(kindIndex(tile.kind))) return false;
  if (isFuriten(state, seat, w)) return false;
  return evaluate(state, seat, tile, { chankan }) !== null;
}


// ---------- 局の開始 ----------

// redeal: 卓返し（同じ局の配り直し）。固有技の残り回数・倍率などは引き継ぐ。
function startRound(state, events, { redeal = false } = {}) {
  const { wall, deadWall } = buildWall(state.rng);
  state.wall = wall;
  state.deadWall = deadWall;
  state.doraRevealed = 1;
  state.kanCount = 0;
  state.anyCall = false;
  state.turnFlags = { rinshan: false };
  state.pending = null;
  state.result = null;
  state.reaction = null;
  state.startQueue = null;
  if (redeal) {
    state.roundEffects.extraTurn = null;
  } else {
    state.roundEffects = freshRoundEffects();
    state.timed = [];
  }
  for (const p of state.players) {
    Object.assign(p, {
      hand: sortTiles(state.wall.splice(0, 13)),
      drawn: null,
      melds: [],
      river: [],
      discardedKinds: [],
      riichi: false,
      doubleRiichi: false,
      ippatsu: false,
      riichiPending: false,
      tempFuriten: false,
      riichiFuriten: false,
      mustDiscardOnly: false,
      usedThisTurn: false,
    });
    if (!redeal) {
      // 固有技は1局に決まった回数だけ使える（持ち越しなし）
      p.usesLeft = p.characterId ? Math.max(0, SKILL_USES_PER_ROUND - (state.nextRoundPenalty[p.seat] || 0)) : 0;
      p.usesThisRound = {};
      p.statuses = [];
    }
  }
  if (!redeal) state.nextRoundPenalty = {};
  state.turn = state.dealer;
  if (!redeal) state.roundStartScores = state.players.map((p) => p.score);
  events.push({
    type: 'roundStart',
    redeal,
    round: { ...state.round },
    dealer: state.dealer,
    doraIndicator: pub(state.deadWall.doraIndicators[0]),
  });
  if (redeal) drawTile(state, state.dealer, events);
  else openStartWindow(state, events);
}

// 局開始時の能力の受付。誰も使えなければそのまま親のツモへ。
function openStartWindow(state, events) {
  const options = {};
  for (let seat = 0; seat < 4; seat++) {
    const acts = abilityActions(state, seat, 'START');
    if (acts.length) options[seat] = [...acts, { type: 'pass' }];
  }
  if (Object.keys(options).length === 0) {
    drawTile(state, state.dealer, events);
    return;
  }
  state.phase = 'START';
  state.pending = { kind: 'start', options, responses: {} };
}

function processStartQueue(state, events) {
  if (!state.startQueue || state.startQueue.length === 0) {
    state.startQueue = null;
    state.pending = null;
    drawTile(state, state.dealer, events);
    return;
  }
  const item = state.startQueue.shift();
  declareAbility(state, item.seat, item.action, events, { type: 'start' });
}

function onTurnStart(state, seat) {
  tickTimed(state, seat);
  state.players[seat].usedThisTurn = false;
}

function drawTile(state, seat, events) {
  if (state.wall.length === 0) {
    exhaustiveDraw(state, events);
    return;
  }
  const p = state.players[seat];
  onTurnStart(state, seat);
  p.drawn = state.wall.shift();
  state.turn = seat;
  state.phase = 'TURN';
  state.pending = null;
  state.turnFlags = { rinshan: false };
  events.push({ type: 'draw', seat, wallLeft: state.wall.length, secret: { tile: pub(p.drawn) } }); // secret は本人にだけ見せる
}

// ---------- 能力：使えるものの一覧 ----------

function usableCommon(state, seat, a) {
  const p = state.players[seat];
  if (isSilenced(state, seat)) return false;
  if (a.kind !== 'passive' && p.usesLeft <= 0) return false;
  if (a.kind === 'ultimate' && p.ultimateUsed) return false;
  if (a.kind === 'active' && p.usedThisTurn) return false;
  if (a.kind === 'passive' && p.usesThisRound[a.id]) return false; // 手動のパッシブは1局1回
  return a.available ? !!a.available(state, seat) : true;
}

// timing: 'START' | 'TURN' | 'RON'
function abilityActions(state, seat, timing) {
  const p = state.players[seat];
  const out = [];
  for (const a of abilitiesOf(p.characterId)) {
    if (a.timing !== timing) continue;
    if (a.kind === 'passive' && !a.manual) continue;
    if (!usableCommon(state, seat, a)) continue;
    out.push({
      type: 'ability',
      id: a.id,
      name: a.name,
      ult: a.kind === 'ultimate',
      react: timing === 'RON',
      desc: a.desc,
      needs: a.needs ? a.needs(state, seat) : [],
    });
  }
  return out;
}

// 入力（対象・牌・種類など）が、配った選択肢の中に収まっているか
function validateNeeds(needs, action) {
  for (const need of needs) {
    const v = action[need.key];
    if (need.kind === 'seat' && !need.seats.includes(v)) return false;
    if (need.kind === 'ownTile' && !need.tileIds.includes(v)) return false;
    if (need.kind === 'tileKind' && !(Number.isInteger(v) && v >= 0 && v < 34 && (!need.kinds || need.kinds.includes(v)))) return false;
    if (need.kind === 'choice' && !need.choices.some((c) => c.value === v)) return false;
  }
  return true;
}

// ---------- 合法手 ----------

export function legalActions(state, seat) {
  if (state.pending && state.pending.options) {
    const opts = state.pending.options[seat];
    if (!opts || state.pending.responses[seat]) return [];
    return opts;
  }
  if (state.phase !== 'TURN' || state.turn !== seat) return [];

  const p = state.players[seat];
  const actions = [];
  const closed = closedTiles(p);
  const abilities = abilityActions(state, seat, 'TURN');

  if (p.mustDiscardOnly) {
    for (const t of p.hand) actions.push({ type: 'discard', tileId: t.id });
    return [...actions, ...abilities];
  }

  if (p.drawn && evaluate(state, seat, null)) actions.push({ type: 'tsumo' });

  if (p.riichi) {
    actions.push({ type: 'discard', tileId: p.drawn.id });
    return [...actions, ...abilities];
  }

  // リーチ：切ってテンパイになる牌
  if (isMenzen(p) && p.score >= 1000 && state.wall.length >= 4) {
    const seen = new Set();
    for (const t of closed) {
      const key = `${t.kind}${t.red ? 'r' : ''}${t.wild ? 'w' : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (tenpaiAfterDiscard(p, t)) actions.push({ type: 'riichi', tileId: t.id });
    }
  }

  for (const t of closed) actions.push({ type: 'discard', tileId: t.id });

  // カン（山が残っていて、合計4回まで）
  if (state.wall.length > 0 && state.kanCount < 4) {
    const counts = toCounts(closed.map((t) => kindIndex(t.kind)));
    for (let k = 0; k < 34; k++) {
      if (counts[k] >= 4) actions.push({ type: 'ankan', kind: k });
    }
    for (const m of p.melds) {
      if (m.type !== 'pon') continue;
      const k = kindIndex(m.tiles[0].kind);
      const t = closed.find((x) => kindIndex(x.kind) === k);
      if (t) actions.push({ type: 'kakan', tileId: t.id });
    }
  }
  return [...actions, ...abilities];
}

function sameAction(a, b) {
  if (a.type !== b.type) return false;
  if (a.type === 'ability') return a.id === b.id;
  if (a.type === 'arrange') return true;
  if (a.tileId !== b.tileId) return false;
  if (a.kind !== b.kind) return false;
  const x = a.tileIds || [];
  const y = b.tileIds || [];
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

// ---------- 操作の適用 ----------

export function applyAction(state, seat, action) {
  if (!action || typeof action !== 'object') throw new Error('不正な操作');
  const legal = legalActions(state, seat).find((a) => sameAction(a, action));
  if (!legal) throw new Error(`不正な操作: seat=${seat} ${JSON.stringify(action)}`);
  const events = [];

  if (legal.type === 'ability') {
    const a = ABILITIES[legal.id];
    if (!validateNeeds(legal.needs, action) || (a.validate && !a.validate(state, seat, action))) {
      throw new Error(`能力の指定が不正: ${legal.id}`);
    }
    // 配った項目だけを取り出す（余計な値は捨てる）
    const params = { type: 'ability', id: legal.id };
    for (const need of legal.needs) params[need.key] = action[need.key];
    state.log.push({ seat, action: params });
    useAbilityAction(state, seat, params, events);
    return { state, events };
  }

  if (legal.type === 'arrange') {
    state.log.push({ seat, action: { type: 'arrange', order: action.order || null } });
    doArrange(state, seat, action.order, events);
    return { state, events };
  }

  state.log.push({ seat, action: legal });
  switch (legal.type) {
    case 'discard': doDiscard(state, seat, legal.tileId, false, events); break;
    case 'riichi': doDiscard(state, seat, legal.tileId, true, events); break;
    case 'tsumo': handleWin(state, [seat], null, null, events); break;
    case 'ankan': doAnkan(state, seat, legal.kind, events); break;
    case 'kakan': doKakan(state, seat, legal.tileId, events); break;
    case 'ron': case 'pon': case 'chi': case 'daiminkan': case 'pass': case 'counter':
      respond(state, seat, legal, events);
      break;
    default: throw new Error(`未対応の操作: ${legal.type}`);
  }
  return { state, events };
}

// 受付窓への返事。全員そろったら窓の種類ごとに解決する。
function respond(state, seat, action, events) {
  const pending = state.pending;
  pending.responses[seat] = action;
  if (!Object.keys(pending.options).every((s) => pending.responses[s])) return;
  switch (pending.kind) {
    case 'call': resolveCalls(state, events); break;
    case 'counter': resolveCounter(state, events); break;
    case 'start': {
      state.startQueue = [state.dealer, ...orderFrom(state.dealer)]
        .filter((s) => pending.responses[s]?.type === 'ability')
        .map((s) => ({ seat: s, action: pending.responses[s] }));
      processStartQueue(state, events);
      break;
    }
    case 'reaction': finishRon(state, pending.ctx, events); break;
    default: throw new Error(`未対応の受付: ${pending.kind}`);
  }
}

// ---------- 能力：宣言 → 打ち消し受付 → 効果 ----------

function useAbilityAction(state, seat, params, events) {
  const pending = state.pending;
  if (pending && pending.kind === 'start') {
    // 局開始時の能力は、全員の返事がそろってから順に解決する
    respond(state, seat, params, events);
    return;
  }
  if (pending && pending.kind === 'reaction') {
    declareAbility(state, seat, params, events, { type: 'reaction', ctx: pending.ctx });
    return;
  }
  declareAbility(state, seat, params, events, { type: 'turn' });
}

function declareAbility(state, seat, params, events, resume) {
  const a = ABILITIES[params.id];
  const p = state.players[seat];
  if (a.kind !== 'passive') p.usesLeft -= 1;
  if (a.kind === 'active') p.usedThisTurn = true;
  p.usesThisRound[a.id] = (p.usesThisRound[a.id] || 0) + 1;
  events.push({ type: 'ability', seat, id: a.id, name: a.name, target: params.target ?? null });

  // 打ち消しが有効な卓では、できる人がいれば受付を開く（パッシブは打ち消せない）
  const options = {};
  if (state.options.counter && a.kind !== 'passive') {
    for (const s of orderFrom(seat)) {
      const q = state.players[s];
      if (q.characterId && q.usesLeft > 0 && !isSilenced(state, s)) {
        options[s] = [{ type: 'counter', name: a.name }, { type: 'pass' }];
      }
    }
  }
  if (Object.keys(options).length === 0) {
    resolveAbility(state, seat, params, resume, events);
    return;
  }
  state.phase = 'COUNTER';
  state.pending = { kind: 'counter', ability: { seat, params, name: a.name }, resume, options, responses: {} };
}

function resolveCounter(state, events) {
  const { ability, resume, responses } = state.pending;
  const counterer = orderFrom(ability.seat).find((s) => responses[s]?.type === 'counter');
  state.pending = null;
  if (counterer === undefined) {
    resolveAbility(state, ability.seat, ability.params, resume, events);
    return;
  }
  // 打ち消し成立：使った側の回数は戻らない（奥義の「1対局1回」は減らない）。打ち消した側も1回ぶん使う。
  state.players[counterer].usesLeft -= 1;
  events.push({ type: 'countered', seat: counterer, by: ability.seat, name: ability.name });
  afterAbility(state, resume, events);
}

function resolveAbility(state, seat, params, resume, events) {
  const a = ABILITIES[params.id];
  const p = state.players[seat];
  let flowHandled = false;
  const api = {
    events,
    // 同じ局を配り直す（卓返し）
    redeal: () => {
      for (const q of state.players) q.riichiPending = false;
      startRound(state, events, { redeal: true });
      flowHandled = true;
    },
    // 山の上 n 枚の並べ替えを本人に聞く（運命改変）
    askArrange: (n) => {
      const tiles = state.wall.slice(0, n);
      state.phase = 'ARRANGE';
      state.pending = {
        kind: 'arrange',
        resume,
        options: { [seat]: [{ type: 'arrange', tiles: tiles.map(pub) }] },
        responses: {},
        ids: tiles.map((t) => t.id),
      };
      flowHandled = true;
    },
  };
  a.apply(state, seat, params, api);
  if (a.kind === 'ultimate') p.ultimateUsed = true;

  // 対象にされたときのフックを呼ぶ
  const target = params.target;
  if (target !== undefined && target !== null && target !== seat) {
    runHooks(state, 'onTargeted', { user: seat, target, events });
  }
  if (!flowHandled) afterAbility(state, resume, events);
}

function doArrange(state, seat, order, events) {
  const { ids, resume } = state.pending;
  const n = ids.length;
  if (order !== undefined && order !== null) {
    const ok = Array.isArray(order) && order.length === n && ids.every((id) => order.includes(id));
    if (!ok) throw new Error('並べ替えの指定が不正');
    const byId = new Map(state.wall.slice(0, n).map((t) => [t.id, t]));
    order.forEach((id, i) => { state.wall[i] = byId.get(id); });
  }
  state.pending = null;
  afterAbility(state, resume, events);
}

// 能力の解決が終わった後、元の流れに戻す
function afterAbility(state, resume, events) {
  state.pending = null;
  if (resume.type === 'turn') {
    state.phase = 'TURN';
  } else if (resume.type === 'start') {
    processStartQueue(state, events);
  } else if (resume.type === 'reaction') {
    finishRon(state, resume.ctx, events);
  }
}

// ---------- 打牌・鳴き ----------

function takeFromClosed(p, tileId) {
  let tile;
  if (p.drawn && p.drawn.id === tileId) {
    tile = p.drawn;
  } else {
    const i = p.hand.findIndex((t) => t.id === tileId);
    tile = p.hand.splice(i, 1)[0];
    if (p.drawn) p.hand.push(p.drawn);
  }
  p.drawn = null;
  sortTiles(p.hand);
  return tile;
}

function commitRiichi(state, seat, events) {
  const p = state.players[seat];
  if (!p.riichiPending) return;
  p.riichiPending = false;
  p.score -= 1000;
  state.round.kyotaku += 1;
  events.push({ type: 'riichiAccepted', seat });
}

function doDiscard(state, seat, tileId, riichi, events) {
  const p = state.players[seat];
  const tsumogiri = !!p.drawn && p.drawn.id === tileId;
  const tile = takeFromClosed(p, tileId);
  if (riichi) {
    p.riichi = true;
    p.doubleRiichi = p.river.length === 0 && !state.anyCall;
    p.ippatsu = true;
    p.riichiPending = true; // リーチ棒は、この打牌がロンされなければ出す
  } else {
    p.ippatsu = false;
  }
  p.tempFuriten = false;
  p.mustDiscardOnly = false;
  p.river.push({ tile, riichi, tsumogiri });
  const k = kindIndex(tile.kind);
  if (!p.discardedKinds.includes(k)) p.discardedKinds.push(k);
  state.turnFlags = { rinshan: false };
  events.push({ type: 'discard', seat, tile: pub(tile), riichi, tsumogiri });
  runHooks(state, 'onDiscard', { seat, tile, events });

  // もう一度手番を行う効果：鳴きもロンも受け付けずに、同じ人がツモる
  if (state.roundEffects.extraTurn === seat) {
    state.roundEffects.extraTurn = null;
    commitRiichi(state, seat, events);
    drawTile(state, seat, events);
    return;
  }
  openCallWindow(state, seat, tile, 'discard', events);
}

function chiOptions(p, k) {
  if (k >= 27) return [];
  const find = (kind, exclude = []) => p.hand.find((t) => kindIndex(t.kind) === kind && !exclude.includes(t.id));
  const opts = [];
  for (const [a, b] of [[k - 2, k - 1], [k - 1, k + 1], [k + 1, k + 2]]) {
    // 同じ色の中に収まる組み合わせだけ
    if (Math.floor(a / 9) !== Math.floor(k / 9) || Math.floor(b / 9) !== Math.floor(k / 9)) continue;
    const ta = find(a);
    const tb = ta && find(b, [ta.id]);
    if (ta && tb) opts.push({ type: 'chi', tileIds: [ta.id, tb.id] });
  }
  return opts;
}

function openCallWindow(state, discarder, tile, kind, events) {
  const k = kindIndex(tile.kind);
  const options = {};
  for (const seat of orderFrom(discarder)) {
    const p = state.players[seat];
    let acts = [];
    if (canRon(state, seat, tile, kind === 'kakan')) acts.push({ type: 'ron' });
    if (kind === 'discard' && state.wall.length > 0 && !p.riichi) {
      const same = p.hand.filter((t) => kindIndex(t.kind) === k);
      if (same.length >= 2) acts.push({ type: 'pon', tileIds: same.slice(0, 2).map((t) => t.id) });
      if (same.length >= 3 && state.kanCount < 4) acts.push({ type: 'daiminkan', tileIds: same.slice(0, 3).map((t) => t.id) });
      if (seat === (discarder + 1) % 4) acts.push(...chiOptions(p, k));
    }
    acts = runHooks(state, 'filterCalls', { seat, kind: k, actions: acts }).actions;
    if (acts.length) options[seat] = [...acts, { type: 'pass' }];
  }
  state.pending = { kind: 'call', discarder, tile, window: kind, options, responses: {} };
  if (Object.keys(options).length === 0) {
    resolveCalls(state, events);
  } else {
    state.phase = 'CALL';
  }
}

function resolveCalls(state, events) {
  const { discarder, tile, window, responses } = state.pending;
  const rons = orderFrom(discarder).filter((s) => responses[s]?.type === 'ron');

  if (rons.length === 0) {
    continueWithoutRon(state, { discarder, tile, window, responses, passedRon: [] }, events);
    return;
  }

  // ロン宣言：放銃側が割り込める能力があれば受付を開く
  const ctx = { rons, discarder, tile, window, chankan: window === 'kakan' };
  state.reaction = { rons, redirectTo: null, reverse: false, nullify: false };
  const acts = abilityActions(state, discarder, 'RON');
  if (acts.length === 0) {
    finishRon(state, ctx, events);
    return;
  }
  state.phase = 'REACTION';
  state.pending = { kind: 'reaction', ctx, options: { [discarder]: [...acts, { type: 'pass' }] }, responses: {} };
}

// ロン宣言の後始末：無効にされていなければ和了、無効なら鳴きなしで続行
function finishRon(state, ctx, events) {
  state.pending = null;
  if (state.reaction && state.reaction.nullify) {
    events.push({ type: 'notice', text: 'ロンは無効になった' });
    state.reaction = null;
    continueWithoutRon(state, { ...ctx, responses: {}, passedRon: ctx.rons }, events);
    return;
  }
  handleWin(state, ctx.rons, ctx.discarder, ctx.tile, events, ctx.chankan);
}

function continueWithoutRon(state, { discarder, tile, window, responses }, events) {
  const k = kindIndex(tile.kind);
  const order = orderFrom(discarder);

  // 見逃し・フリテン：待ちに含まれる牌が出たのに和了しなかった人
  for (const s of order) {
    const p = state.players[s];
    if (p.drawn) continue;
    if (waitsOf(state, s).includes(k)) {
      if (p.riichi) p.riichiFuriten = true;
      else p.tempFuriten = true;
    }
  }

  commitRiichi(state, discarder, events);
  state.pending = null;

  if (window === 'kakan') {
    finishKan(state, discarder, events);
    return;
  }

  const caller = order.find((s) => responses[s]?.type === 'pon' || responses[s]?.type === 'daiminkan')
    ?? order.find((s) => responses[s]?.type === 'chi');

  if (caller === undefined) {
    drawTile(state, (discarder + 1) % 4, events);
    return;
  }

  // 鳴き
  const act = responses[caller];
  const p = state.players[caller];
  const dp = state.players[discarder];
  const taken = act.tileIds.map((id) => p.hand.splice(p.hand.findIndex((t) => t.id === id), 1)[0]);
  dp.river.pop();
  state.anyCall = true;
  for (const q of state.players) q.ippatsu = false;
  const type = act.type === 'daiminkan' ? 'minkan' : act.type;
  p.melds.push({ type, tiles: [...taken, tile], from: discarder });
  state.turn = caller;
  onTurnStart(state, caller);
  events.push({ type: 'call', seat: caller, call: type, from: discarder });

  if (type === 'minkan') {
    finishKan(state, caller, events);
  } else {
    p.drawn = null;
    p.mustDiscardOnly = true;
    state.phase = 'TURN';
    state.turnFlags = { rinshan: false };
  }
}

function doAnkan(state, seat, kind, events) {
  const p = state.players[seat];
  const all = closedTiles(p);
  const tiles = all.filter((t) => kindIndex(t.kind) === kind).slice(0, 4);
  p.hand = sortTiles(all.filter((t) => !tiles.includes(t)));
  p.drawn = null;
  p.melds.push({ type: 'ankan', tiles, from: seat });
  state.anyCall = true;
  for (const q of state.players) q.ippatsu = false;
  events.push({ type: 'call', seat, call: 'ankan', from: seat });
  finishKan(state, seat, events);
}

function doKakan(state, seat, tileId, events) {
  const p = state.players[seat];
  const all = closedTiles(p);
  const tile = all.find((t) => t.id === tileId);
  p.hand = sortTiles(all.filter((t) => t.id !== tileId));
  p.drawn = null;
  const meld = p.melds.find((m) => m.type === 'pon' && m.tiles[0].kind === tile.kind);
  meld.type = 'kakan';
  meld.tiles.push(tile);
  state.anyCall = true;
  for (const q of state.players) q.ippatsu = false;
  events.push({ type: 'call', seat, call: 'kakan', from: seat });
  openCallWindow(state, seat, tile, 'kakan', events); // 槍槓の受付
}

// カン成立後：嶺上牌を引き、新ドラをめくる
function finishKan(state, seat, events) {
  const p = state.players[seat];
  state.kanCount += 1;
  p.drawn = state.deadWall.rinshan.shift();
  if (state.wall.length > 0) state.deadWall.extra.push(state.wall.pop());
  state.doraRevealed = Math.min(5, state.doraRevealed + 1);
  state.turn = seat;
  state.phase = 'TURN';
  state.pending = null;
  state.turnFlags = { rinshan: true };
  p.mustDiscardOnly = false;
  events.push({ type: 'draw', seat, wallLeft: state.wall.length, rinshan: true, secret: { tile: pub(p.drawn) } });
}

// ---------- 局の終了 ----------

function applyPayments(state, payments) {
  for (const pay of payments) {
    state.players[pay.from].score -= pay.amount;
    state.players[pay.to].score += pay.amount;
  }
}

function handleWin(state, winners, loser, ronTile, events, chankan = false) {
  const reaction = (loser !== null && state.reaction) || { redirectTo: null, reverse: false };
  const mult = state.roundEffects.scoreMultiplier;
  const wins = [];

  winners.forEach((seat, idx) => {
    const p = state.players[seat];
    const result = evaluate(state, seat, ronTile, { chankan });
    const notes = [];
    // 本場はダブロンでも頭ハネ（放銃者に近い人）だけに付ける
    let payments = calcPayments({
      base: result.base,
      winner: seat,
      loser,
      dealer: state.dealer,
      honba: idx === 0 ? state.round.honba : 0,
    });

    // 適用順は固定：支払う人の変更 → 倍率 → 軽減 → 追加
    if (reaction.redirectTo !== null) {
      for (const pay of payments) if (pay.from === loser) pay.from = reaction.redirectTo;
      notes.push(`支払いは席${reaction.redirectTo}に押し付けられた`);
    }
    if (reaction.reverse) {
      payments = payments.map((pay) => ({ from: pay.to, to: pay.from, amount: pay.amount }));
      notes.push('点数は逆に和了者が払う');
    }
    const m = mult * (state.roundEffects.winMultiplier[seat] || 1);
    if (m !== 1) {
      for (const pay of payments) pay.amount *= m;
      notes.push(`点数${m}倍`);
    }
    const hookCtx = { win: { seat, loser, tsumo: loser === null }, payments, notes, reversed: reaction.reverse };
    runHooks(state, 'modifyPayments', { ...hookCtx, phase: 'reduce' });
    runHooks(state, 'modifyPayments', { ...hookCtx, phase: 'extra' });

    wins.push({
      seat,
      from: loser,
      tsumo: loser === null,
      yaku: result.yaku,
      han: result.han,
      fu: result.fu,
      yakuman: result.yakuman,
      limit: limitName(result.han, result.fu, result.yakuman),
      payments,
      points: payments.filter((x) => x.to === seat).reduce((s, x) => s + x.amount, 0)
        - payments.filter((x) => x.from === seat).reduce((s, x) => s + x.amount, 0),
      hand: closedTiles(p).slice(),
      winTile: ronTile ?? p.drawn,
      melds: p.melds,
      notes,
    });
  });

  for (const w of wins) applyPayments(state, w.payments);
  for (const w of wins) {
    runHooks(state, 'onWin', { winner: w.seat, loser, tsumo: w.tsumo, reversed: reaction.reverse, notes: w.notes, events });
  }
  // 供託は頭ハネ
  const kyotaku = state.round.kyotaku;
  state.players[winners[0]].score += kyotaku * 1000;
  state.round.kyotaku = 0;
  for (const p of state.players) p.riichiPending = false;
  state.reaction = null;

  const renchan = winners.includes(state.dealer);
  finishRound(state, {
    type: 'win',
    wins,
    kyotaku,
    uraIndicators: state.deadWall.uraIndicators.slice(0, state.doraRevealed),
    renchan,
    winners,
  }, renchan ? state.round.honba + 1 : 0, events);
}

function exhaustiveDraw(state, events) {
  const notes = [];
  let tenpai = state.players.filter((p) => waitsOf(state, p.seat).length > 0).map((p) => p.seat);
  tenpai = runHooks(state, 'modifyTenpai', { tenpai, notes }).tenpai.sort((a, b) => a - b);
  if (tenpai.length > 0 && tenpai.length < 4) {
    const total = 3000 * state.roundEffects.scoreMultiplier;
    const noten = [0, 1, 2, 3].filter((s) => !tenpai.includes(s));
    for (const s of noten) state.players[s].score -= total / noten.length;
    for (const s of tenpai) state.players[s].score += total / tenpai.length;
  }
  const renchan = tenpai.includes(state.dealer);
  finishRound(state, { type: 'draw', tenpai, renchan, notes, winners: [] }, state.round.honba + 1, events);
}

function finishRound(state, result, nextHonba, events) {
  // 和了れなかった人が払う罰（オールインなど）
  const notes = result.notes || [];
  for (const pen of state.roundEffects.penalties) {
    if (result.winners.includes(pen.seat)) continue;
    const each = pen.each * state.roundEffects.scoreMultiplier;
    for (const s of orderFrom(pen.seat)) {
      state.players[pen.seat].score -= each;
      state.players[s].score += each;
    }
    notes.push(`${pen.label}：席${pen.seat} が他の3人に${each}点ずつ払う`);
  }
  state.phase = 'ROUND_END';
  state.pending = null;
  state.roundsPlayed += 1;
  const scores = state.players.map((p) => p.score);
  state.result = {
    ...result,
    notes,
    nextHonba,
    scores,
    deltas: scores.map((s, i) => s - state.roundStartScores[i]),
  };
  events.push({ type: 'roundEnd', result: { type: result.type, wins: (result.wins || []).map((w) => ({ seat: w.seat, tsumo: w.tsumo })) } });
}

// 次の局へ。最終局が終わっていれば GAME_END にする。
export function nextRound(state) {
  if (state.phase !== 'ROUND_END') throw new Error('局が終わっていない');
  const events = [];
  const { renchan, nextHonba } = state.result;
  state.round.honba = nextHonba;
  if (!renchan) {
    state.dealer = (state.dealer + 1) % 4;
    state.round.number += 1;
  }
  if (state.round.number > state.options.rounds) {
    state.phase = 'GAME_END';
    const ranking = state.players
      .map((p) => ({ seat: p.seat, score: p.score }))
      // 同点は起家に近い方が上
      .sort((a, b) => b.score - a.score ||
        ((a.seat - state.firstDealer + 4) % 4) - ((b.seat - state.firstDealer + 4) % 4));
    state.result = { type: 'gameEnd', ranking, scores: state.players.map((p) => p.score) };
    events.push({ type: 'gameEnd' });
    return { state, events };
  }
  startRound(state, events);
  return { state, events };
}
