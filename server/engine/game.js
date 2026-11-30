// 局の進行。通信を知らない純粋ロジック（Socket.io・タイマー・Math.random・Date.now は使わない）。
//
//   createGame(seed, options)        対局を作り、最初の局を配る
//   legalActions(state, seat)        その席が今できる操作の一覧
//   applyAction(state, seat, action) 操作を適用し { state, events } を返す（state は同じオブジェクトを更新する）
//   nextRound(state)                 局の結果表示のあと次の局へ進める
//
// フェーズ: TURN（手番の人の打牌待ち）/ CALL（鳴き・ロンの受付）/ ROUND_END / GAME_END
import { createRng, int } from './rng.js';
import { kindIndex, tilesToCounts, sortTiles, doraOf } from './tiles.js';
import { buildWall } from './wall.js';
import { isAgari } from './agari.js';
import { waits as calcWaits } from './shanten.js';
import { evaluateHand } from './yaku.js';
import { calcPayments, limitName } from './score.js';

const DEFAULTS = { startScore: 25000, rounds: 4 };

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
    })),
    pending: null,
    result: null,
    log: [],
  };
  state.dealer = int(rng, 4);
  state.firstDealer = state.dealer;
  startRound(state, []);
  return state;
}

// ---------- 参照用の小道具 ----------

const closedTiles = (p) => (p.drawn ? [...p.hand, p.drawn] : p.hand);
const kindsOf = (tiles) => tiles.map((t) => kindIndex(t.kind));
const seatWindOf = (state, seat) => 27 + ((seat - state.dealer + 4) % 4);
const isMenzen = (p) => p.melds.every((m) => m.type === 'ankan');

function meldSets(p) {
  return p.melds.map((m) => {
    const kind = Math.min(...kindsOf(m.tiles));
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

// その席の待ち牌（門前部分が 3n+1 枚のとき）
export function waitsOf(state, seat) {
  const p = state.players[seat];
  return calcWaits(tilesToCounts(p.hand), p.melds.length);
}

// 和了したときの役・点数。winTile はロン牌（ツモなら null でツモ牌を使う）。
function evaluate(state, seat, winTile, { chankan = false } = {}) {
  const p = state.players[seat];
  const tsumo = winTile === null;
  const tile = tsumo ? p.drawn : winTile;
  if (!tile) return null;
  const closed = tsumo ? closedTiles(p) : [...p.hand, winTile];
  const counts = tilesToCounts(closed);
  if (!isAgari(counts, p.melds.length)) return null;
  const firstTurn = p.river.length === 0 && !state.anyCall;
  const allOwn = [...closed, ...p.melds.flatMap((m) => m.tiles)];
  return evaluateHand({
    closed: kindsOf(closed),
    melds: meldSets(p),
    winKind: kindIndex(tile.kind),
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
    redCount: allOwn.filter((t) => t.red).length,
  });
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

function startRound(state, events) {
  const { wall, deadWall } = buildWall(state.rng);
  state.wall = wall;
  state.deadWall = deadWall;
  state.doraRevealed = 1;
  state.kanCount = 0;
  state.anyCall = false;
  state.turnFlags = { rinshan: false };
  state.pending = null;
  state.result = null;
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
    });
  }
  state.turn = state.dealer;
  state.roundStartScores = state.players.map((p) => p.score);
  events.push({
    type: 'roundStart',
    round: { ...state.round },
    dealer: state.dealer,
    doraIndicator: state.deadWall.doraIndicators[0],
  });
  drawTile(state, state.dealer, events);
}

function drawTile(state, seat, events) {
  if (state.wall.length === 0) {
    exhaustiveDraw(state, events);
    return;
  }
  const p = state.players[seat];
  p.drawn = state.wall.shift();
  state.turn = seat;
  state.phase = 'TURN';
  state.turnFlags = { rinshan: false };
  events.push({ type: 'draw', seat, wallLeft: state.wall.length, secret: { tile: p.drawn } }); // secret は本人にだけ見せる
}

// ---------- 合法手 ----------

export function legalActions(state, seat) {
  if (state.phase === 'CALL') {
    const opts = state.pending.options[seat];
    if (!opts || state.pending.responses[seat]) return [];
    return opts;
  }
  if (state.phase !== 'TURN' || state.turn !== seat) return [];

  const p = state.players[seat];
  const actions = [];
  const closed = closedTiles(p);

  if (p.mustDiscardOnly) {
    for (const t of p.hand) actions.push({ type: 'discard', tileId: t.id });
    return actions;
  }

  if (p.drawn && evaluate(state, seat, null)) actions.push({ type: 'tsumo' });

  if (p.riichi) {
    actions.push({ type: 'discard', tileId: p.drawn.id });
    return actions;
  }

  // リーチ：切ってテンパイになる牌
  if (isMenzen(p) && p.score >= 1000 && state.wall.length >= 4) {
    const seen = new Set();
    for (const t of closed) {
      const key = `${t.kind}${t.red ? 'r' : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rest = closed.filter((x) => x.id !== t.id);
      if (calcWaits(tilesToCounts(rest), p.melds.length).length > 0) {
        actions.push({ type: 'riichi', tileId: t.id });
      }
    }
  }

  for (const t of closed) actions.push({ type: 'discard', tileId: t.id });

  // カン（山が残っていて、合計4回まで）
  if (state.wall.length > 0 && state.kanCount < 4) {
    const counts = tilesToCounts(closed);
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
  return actions;
}

function sameAction(a, b) {
  if (a.type !== b.type) return false;
  if (a.tileId !== b.tileId) return false;
  if (a.kind !== b.kind) return false;
  const x = a.tileIds || [];
  const y = b.tileIds || [];
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

// ---------- 操作の適用 ----------

export function applyAction(state, seat, action) {
  const legal = legalActions(state, seat).find((a) => sameAction(a, action));
  if (!legal) throw new Error(`不正な操作: seat=${seat} ${JSON.stringify(action)}`);
  const events = [];
  state.log.push({ seat, action: legal });

  switch (legal.type) {
    case 'discard': doDiscard(state, seat, legal.tileId, false, events); break;
    case 'riichi': doDiscard(state, seat, legal.tileId, true, events); break;
    case 'tsumo': handleWin(state, [seat], null, null, events); break;
    case 'ankan': doAnkan(state, seat, legal.kind, events); break;
    case 'kakan': doKakan(state, seat, legal.tileId, events); break;
    case 'ron': case 'pon': case 'chi': case 'daiminkan': case 'pass':
      state.pending.responses[seat] = legal;
      if (Object.keys(state.pending.options).every((s) => state.pending.responses[s])) {
        resolveCalls(state, events);
      }
      break;
    default: throw new Error(`未対応の操作: ${legal.type}`);
  }
  return { state, events };
}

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
  events.push({ type: 'discard', seat, tile, riichi, tsumogiri });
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
  for (let i = 1; i <= 3; i++) {
    const seat = (discarder + i) % 4;
    const p = state.players[seat];
    const acts = [];
    if (canRon(state, seat, tile, kind === 'kakan')) acts.push({ type: 'ron' });
    if (kind === 'discard' && state.wall.length > 0 && !p.riichi) {
      const same = p.hand.filter((t) => kindIndex(t.kind) === k);
      if (same.length >= 2) acts.push({ type: 'pon', tileIds: same.slice(0, 2).map((t) => t.id) });
      if (same.length >= 3 && state.kanCount < 4) acts.push({ type: 'daiminkan', tileIds: same.slice(0, 3).map((t) => t.id) });
      if (i === 1) acts.push(...chiOptions(p, k));
    }
    if (acts.length) options[seat] = [...acts, { type: 'pass' }];
  }
  state.pending = { discarder, tile, kind, options, responses: {} };
  if (Object.keys(options).length === 0) {
    resolveCalls(state, events);
  } else {
    state.phase = 'CALL';
  }
}

function resolveCalls(state, events) {
  const { discarder, tile, kind, responses } = state.pending;
  const k = kindIndex(tile.kind);
  const order = [1, 2, 3].map((i) => (discarder + i) % 4);
  const rons = order.filter((s) => responses[s]?.type === 'ron');

  if (rons.length) {
    state.pending = null;
    handleWin(state, rons, discarder, tile, events, kind === 'kakan');
    return;
  }

  // 見逃し・フリテン：待ちに含まれる牌が出たのに和了しなかった人
  for (const s of order) {
    const p = state.players[s];
    if (p.drawn) continue;
    if (waitsOf(state, s).includes(k)) {
      if (p.riichi) p.riichiFuriten = true;
      else p.tempFuriten = true;
    }
  }

  // リーチ成立
  const dp = state.players[discarder];
  if (dp.riichiPending) {
    dp.riichiPending = false;
    dp.score -= 1000;
    state.round.kyotaku += 1;
    events.push({ type: 'riichiAccepted', seat: discarder });
  }

  state.pending = null;

  if (kind === 'kakan') {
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
  const taken = act.tileIds.map((id) => p.hand.splice(p.hand.findIndex((t) => t.id === id), 1)[0]);
  dp.river.pop();
  state.anyCall = true;
  for (const q of state.players) q.ippatsu = false;
  const type = act.type === 'daiminkan' ? 'minkan' : act.type;
  p.melds.push({ type, tiles: [...taken, tile], from: discarder });
  state.turn = caller;
  events.push({ type: 'call', seat: caller, call: type, tiles: [...taken, tile], from: discarder });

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
  events.push({ type: 'call', seat, call: 'ankan', tiles, from: seat });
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
  events.push({ type: 'call', seat, call: 'kakan', tiles: meld.tiles, from: seat });
  openCallWindow(state, seat, tile, 'kakan', events); // 槍槓の受付
}

// カン成立後：嶺上牌を引き、新ドラをめくる
function finishKan(state, seat, events) {
  const p = state.players[seat];
  state.kanCount += 1;
  p.drawn = state.deadWall.rinshan.shift();
  if (state.wall.length > 0) state.deadWall.extra.push(state.wall.pop());
  state.doraRevealed += 1;
  state.turn = seat;
  state.phase = 'TURN';
  state.turnFlags = { rinshan: true };
  p.mustDiscardOnly = false;
  events.push({ type: 'newDora', indicator: state.deadWall.doraIndicators[state.doraRevealed - 1] });
  events.push({ type: 'draw', seat, wallLeft: state.wall.length, rinshan: true, secret: { tile: p.drawn } });
}

// ---------- 局の終了 ----------

function applyPayments(state, payments) {
  for (const pay of payments) {
    state.players[pay.from].score -= pay.amount;
    state.players[pay.to].score += pay.amount;
  }
}

function handleWin(state, winners, loser, ronTile, events, chankan = false) {
  const wins = [];
  winners.forEach((seat, idx) => {
    const p = state.players[seat];
    const result = evaluate(state, seat, ronTile, { chankan });
    // 本場はダブロンでも頭ハネ（放銃者に近い人）だけに付ける
    const payments = calcPayments({
      base: result.base,
      winner: seat,
      loser,
      dealer: state.dealer,
      honba: idx === 0 ? state.round.honba : 0,
    });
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
      points: payments.reduce((s, x) => s + x.amount, 0),
      hand: closedTiles(p).slice(),
      winTile: ronTile ?? p.drawn,
      melds: p.melds,
    });
  });

  for (const w of wins) applyPayments(state, w.payments);
  // 供託は頭ハネ
  const kyotaku = state.round.kyotaku;
  state.players[winners[0]].score += kyotaku * 1000;
  state.round.kyotaku = 0;
  for (const p of state.players) p.riichiPending = false;

  const renchan = winners.includes(state.dealer);
  finishRound(state, {
    type: 'win',
    wins,
    kyotaku,
    uraIndicators: state.deadWall.uraIndicators.slice(0, state.doraRevealed),
    renchan,
  }, renchan ? state.round.honba + 1 : 0, events);
}

function exhaustiveDraw(state, events) {
  const tenpai = state.players.filter((p) => waitsOf(state, p.seat).length > 0).map((p) => p.seat);
  const payments = [];
  if (tenpai.length > 0 && tenpai.length < 4) {
    const noten = [0, 1, 2, 3].filter((s) => !tenpai.includes(s));
    const pay = 3000 / noten.length;
    const get = 3000 / tenpai.length;
    for (const s of noten) state.players[s].score -= pay;
    for (const s of tenpai) state.players[s].score += get;
    for (const s of noten) payments.push({ seat: s, amount: -pay });
    for (const s of tenpai) payments.push({ seat: s, amount: get });
  }
  const renchan = tenpai.includes(state.dealer);
  finishRound(state, { type: 'draw', tenpai, payments, renchan }, state.round.honba + 1, events);
}

function finishRound(state, result, nextHonba, events) {
  state.phase = 'ROUND_END';
  state.pending = null;
  const scores = state.players.map((p) => p.score);
  state.result = { ...result, nextHonba, scores, deltas: scores.map((s, i) => s - state.roundStartScores[i]) };
  events.push({ type: 'roundEnd', result: state.result });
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
    state.result = { type: 'gameEnd', ranking };
    events.push({ type: 'gameEnd', ranking });
    return { state, events };
  }
  startRound(state, events);
  return { state, events };
}
