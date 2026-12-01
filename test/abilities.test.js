// 能力のテスト。毎回「牌の実体が136個で重複も欠けもない」を確認する。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions, applyAction, nextRound, allTiles, waitsOf } from '../server/engine/game.js';
import { viewFor, eventsFor } from '../server/engine/view.js';
import { indexKind, kindIndex, sortTiles, parseKinds, doraOf } from '../server/engine/tiles.js';
import { ABILITIES, CHARACTERS } from '../server/engine/abilities/index.js';
import { runGame, charactersFor } from '../scripts/sim.js';

// ---------- 小道具 ----------

function assertIntact(state) {
  const ids = allTiles(state).map((t) => t.id).sort((a, b) => a - b);
  assert.equal(ids.length, 136, '牌は136枚');
  ids.forEach((id, i) => assert.equal(id, i, '重複も欠けもない'));
  for (const p of state.players) {
    const n = p.hand.length + (p.drawn ? 1 : 0) + p.melds.length * 3;
    assert.ok(n === 13 || n === 14, `手牌は13枚か14枚（${n}）`);
  }
}

// 受付窓を全員パスで閉じる
function passAll(state) {
  for (let g = 0; state.pending && g < 60; g++) {
    const cur = state.pending;
    for (const s of Object.keys(cur.options).map(Number)) {
      if (state.pending !== cur) break;
      const acts = legalActions(state, s);
      if (acts.length) applyAction(state, s, acts.find((a) => a.type === 'pass') || acts[0]);
    }
  }
}

// 親が myChar、下家から順に others のキャラ。親の手番から始まる。
function setup(myChar, others = [null, null, null], { seed = 1, skipStart = true, counter = false } = {}) {
  const dealer = createGame(seed).dealer;
  const characters = [null, null, null, null];
  characters[dealer] = myChar;
  others.forEach((c, i) => { characters[(dealer + i + 1) % 4] = c; });
  const state = createGame(seed, { characters, counter });
  if (skipStart) passAll(state);
  const seats = [1, 2, 3].map((i) => (dealer + i) % 4);
  return { state, me: dealer, next: seats[0], across: seats[1], prev: seats[2], seats };
}

// 牌の種類を入れ替えて、指定した牌を望みの種類にする（実体は動かさないので136枚は変わらない）
function setKinds(state, targets, kinds) {
  const fixed = new Set(targets);
  const pool = allTiles(state).filter((t) => !fixed.has(t));
  targets.forEach((t, i) => {
    const want = indexKind(kinds[i]);
    if (t.kind === want) return;
    const other = pool.find((x) => x.kind === want);
    assert.ok(other, `${want} が足りない`);
    for (const key of ['kind', 'origKind', 'red']) [t[key], other[key]] = [other[key], t[key]];
  });
}

function setHand(state, seat, handStr, drawnStr = null) {
  const p = state.players[seat];
  const targets = [...p.hand, ...(drawnStr && p.drawn ? [p.drawn] : [])];
  setKinds(state, targets, [...parseKinds(handStr), ...(drawnStr && p.drawn ? parseKinds(drawnStr) : [])]);
  sortTiles(p.hand);
}

// 能力を使い、打ち消しの受付は全員パスで流す
function use(state, seat, id, params = {}) {
  const res = applyAction(state, seat, { type: 'ability', id, ...params });
  const events = [...res.events];
  while (state.pending && state.pending.kind === 'counter') {
    const cur = state.pending;
    for (const s of Object.keys(cur.options).map(Number)) {
      if (state.pending !== cur) break;
      events.push(...applyAction(state, s, { type: 'pass' }).events);
    }
  }
  return events;
}

// 親の第一ツモで和了ると天和になるので、鳴きが入った扱いにして避ける。ドラも乗らない牌にする。
function plainTsumo(state, seat, { ura = '1z' } = {}) {
  state.anyCall = true;
  setHand(state, seat, '123m456p789s23s99m', '1s');
  setKinds(state, [state.deadWall.doraIndicators[0]], parseKinds('1z'));
  setKinds(state, [state.deadWall.uraIndicators[0]], parseKinds(ura));
  applyAction(state, seat, { type: 'tsumo' });
}

const closed = (p) => (p.drawn ? [...p.hand, p.drawn] : p.hand);
const TENPAI = '234m456p678s34s55p'; // 2s・5s 待ち（断么九・平和）
const GARBAGE = '147m258p369s1234z';

// seat が discarder の捨て牌でロンできる状況を作り、ロン宣言まで進める。
// 戻り値の時点で、リアクション受付（あれば）か局終了になっている。
function ronSituation(state, winner, discarder) {
  setHand(state, winner, TENPAI);
  state.players[winner].discardedKinds = []; // フリテンにならないように
  const d = state.players[discarder];
  assert.equal(state.turn, discarder);
  setKinds(state, [d.drawn], parseKinds('5s'));
  applyAction(state, discarder, { type: 'discard', tileId: d.drawn.id });
  assert.equal(state.pending.kind, 'call');
  for (const s of Object.keys(state.pending.options).map(Number)) {
    if (!state.pending || state.pending.kind !== 'call') break;
    applyAction(state, s, { type: s === winner ? 'ron' : 'pass' });
  }
}

// ---------- 錬金術師 ----------

test('錬金：手牌1枚が指定した牌に変わり、固有技の回数を1回使う', () => {
  const { state, me } = setup('renkinjutsushi');
  const p = state.players[me];
  const t = p.hand[0];
  use(state, me, 'renkin', { tileId: t.id, kind: 33 });
  assert.equal(t.kind, 'z7');
  assert.equal(p.usesLeft, 1);
  assert.equal(state.phase, 'TURN');
  assertIntact(state);
});

test('錬金：同じ牌が5枚になっても和了判定が動く', () => {
  const { state, me } = setup('renkinjutsushi');
  const p = state.players[me];
  setHand(state, me, '1111m234p567s888s', '9p');
  use(state, me, 'renkin', { tileId: p.drawn.id, kind: 0 });
  assert.equal(closed(p).filter((t) => t.kind === 'm1').length, 5);
  assert.ok(legalActions(state, me).some((a) => a.type === 'tsumo'), '5枚目でもツモ和了できる');
  assertIntact(state);
});

test('複製：手牌1枚が別の1枚と同じ牌になる', () => {
  const { state, me } = setup('renkinjutsushi');
  const p = state.players[me];
  setHand(state, me, GARBAGE);
  const [a, b] = [p.hand[0], p.hand[12]];
  use(state, me, 'fukusei', { tileId: a.id, sourceId: b.id });
  assert.equal(a.kind, b.kind);
  assert.equal(p.usesLeft, 1);
  assertIntact(state);
});

test('万能牌：どの牌としても使え、待ちが広がる。奥義は1対局1回', () => {
  const { state, me } = setup('renkinjutsushi');
  const p = state.players[me];
  setHand(state, me, '123m456p789s99m2s1z', '7z');
  const t = p.hand.find((x) => x.kind === 'z1');
  use(state, me, 'bannou', { tileId: t.id });
  assert.equal(t.wild, true);
  assert.equal(p.ultimateUsed, true);
  assert.ok(!legalActions(state, me).some((a) => a.type === 'ability' && a.id === 'bannou'));
  applyAction(state, me, { type: 'discard', tileId: p.drawn.id });
  // 2索＋万能牌：1〜4索のどれでも和了れる
  const w = waitsOf(state, me);
  for (const k of parseKinds('1234s')) assert.ok(w.includes(k));
  assertIntact(state);
});

test('変成：局開始時に手牌1枚の数字を±1できる（1局1回）', () => {
  const { state, me } = setup('renkinjutsushi', [null, null, null], { skipStart: false });
  assert.equal(state.phase, 'START');
  const p = state.players[me];
  const act = legalActions(state, me).find((a) => a.id === 'hensei');
  const t = p.hand.find((x) => x.kind[0] !== 'z' && Number(x.kind[1]) < 9);
  const before = kindIndex(t.kind);
  applyAction(state, me, { type: 'ability', id: 'hensei', tileId: t.id, delta: 1 });
  assert.ok(act);
  assert.equal(kindIndex(t.kind), before + 1);
  assert.equal(state.phase, 'TURN');
  assertIntact(state);
});

test('変成：9を+1するような指定は弾く', () => {
  const { state, me } = setup('renkinjutsushi', [null, null, null], { skipStart: false });
  const p = state.players[me];
  setHand(state, me, '999m999p999s1234z');
  assert.throws(() => applyAction(state, me, { type: 'ability', id: 'hensei', tileId: p.hand[0].id, delta: 1 }));
});

// ---------- 盗賊 ----------

test('スリ：和了すると支払った人から追加で1000点ずつ', () => {
  const { state, me, seats } = setup('touzoku');
  plainTsumo(state, me);
  // 親の平和ツモ 2翻20符 = 700オール、スリで各+1000
  for (const s of seats) assert.equal(state.result.deltas[s], -1700);
  assert.equal(state.result.deltas[me], 5100);
  assertIntact(state);
});

test('河拾い：河の牌と手牌を入れ替える', () => {
  const { state, me, next } = setup('touzoku');
  const p = state.players[me];
  const riverTile = state.wall.pop();
  state.players[next].river.push({ tile: riverTile, riichi: false, tsumogiri: false });
  const mine = p.hand[0];
  use(state, me, 'kawahiroi', { riverTileId: riverTile.id, tileId: mine.id });
  assert.ok(closed(p).includes(riverTile));
  assert.equal(state.players[next].river[0].tile, mine);
  assert.equal(p.melds.length, 0, '鳴き扱いにならない');
  assertIntact(state);
});

test('強奪：相手の手牌1枚と自分の1枚が入れ替わる', () => {
  const { state, me, next } = setup('touzoku');
  const p = state.players[me];
  const q = state.players[next];
  const mine = p.hand[3];
  const before = new Set(q.hand.map((t) => t.id));
  use(state, me, 'goudatsu', { target: next, tileId: mine.id });
  assert.ok(q.hand.includes(mine));
  assert.equal(closed(p).filter((t) => before.has(t.id)).length, 1);
  assert.equal(q.hand.length, 13);
  assertIntact(state);
});

test('強奪：リーチ中の相手は対象にできない', () => {
  const { state, me, next } = setup('touzoku');
  state.players[next].riichi = true;
  const act = legalActions(state, me).find((a) => a.id === 'goudatsu');
  assert.ok(!act.needs[0].seats.includes(next));
  assert.throws(() => applyAction(state, me, { type: 'ability', id: 'goudatsu', target: next, tileId: state.players[me].hand[0].id }));
});

test('大泥棒：手牌を丸ごと交換する', () => {
  const { state, me, across } = setup('touzoku');
  const mine = state.players[me].hand.map((t) => t.id);
  const theirs = state.players[across].hand.map((t) => t.id);
  use(state, me, 'oodorobou', { target: across });
  assert.deepEqual(state.players[me].hand.map((t) => t.id).sort(), theirs.sort());
  assert.deepEqual(state.players[across].hand.map((t) => t.id).sort(), mine.sort());
  assertIntact(state);
});

// ---------- 爆弾魔 ----------

test('誘爆：自分に放銃した相手は、次の局に固有技を1回しか使えない', () => {
  const { state, me, next } = setup('bakudanma');
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  ronSituation(state, me, next);
  assert.equal(state.phase, 'ROUND_END');
  state.players[next].characterId = 'bakuto';
  nextRound(state);
  assert.equal(state.players[next].usesLeft, 1);
  assert.equal(state.players[me].usesLeft, 2);
  assertIntact(state);
});

test('爆破：相手の手牌2枚が山の上2枚と入れ替わる', () => {
  const { state, me, next } = setup('bakudanma');
  const q = state.players[next];
  const top = [state.wall[0], state.wall[1]];
  use(state, me, 'bakuha', { target: next });
  assert.ok(top.every((t) => q.hand.includes(t)));
  assert.ok(!q.hand.includes(state.wall[0]) && !q.hand.includes(state.wall[1]));
  assert.equal(q.hand.length, 13);
  assertIntact(state);
});

test('リーチ破り：相手のリーチを解除し、リーチ棒は供託に残る', () => {
  const { state, me, next } = setup('bakudanma');
  const q = state.players[next];
  q.riichi = true;
  q.score -= 1000;
  state.round.kyotaku = 1;
  use(state, me, 'riichiyaburi', { target: next });
  assert.equal(q.riichi, false);
  assert.equal(state.round.kyotaku, 1);
  assert.equal(q.score, 24000);
});

test('卓返し：全員配り直し。点数と供託はそのまま、親のツモから', () => {
  const { state, me, next } = setup('bakudanma');
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  applyAction(state, next, { type: 'discard', tileId: state.players[next].drawn.id });
  passAll(state);
  // 手番を親に戻すまで進める
  while (state.turn !== me) {
    applyAction(state, state.turn, { type: 'discard', tileId: state.players[state.turn].drawn.id });
    passAll(state);
  }
  state.round.kyotaku = 2;
  const scores = state.players.map((p) => p.score);
  use(state, me, 'takugaeshi');
  assert.deepEqual(state.players.map((p) => p.score), scores);
  assert.equal(state.round.kyotaku, 2);
  for (const p of state.players) {
    assert.equal(p.river.length, 0);
    assert.equal(p.hand.length, 13);
  }
  assert.equal(state.phase, 'TURN');
  assert.equal(state.turn, state.dealer);
  assert.equal(state.players[me].ultimateUsed, true);
  assertIntact(state);
});

// ---------- 支配者 ----------

function drainWall(state) {
  state.deadWall.extra.push(...state.wall.splice(0));
}

test('王の取り分：流局時、ノーテンでもテンパイ扱い', () => {
  const { state, me } = setup('shihaisha');
  for (const p of state.players) setHand(state, p.seat, GARBAGE);
  drainWall(state);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  assert.equal(state.phase, 'ROUND_END');
  assert.deepEqual(state.result.tenpai, [me]);
  assert.equal(state.result.deltas[me], 3000);
  assertIntact(state);
});

test('ドラ指定：ドラ表示牌が書き換わる', () => {
  const { state, me } = setup('shihaisha');
  use(state, me, 'dorashitei', { index: 0, kind: 31 });
  assert.equal(state.deadWall.doraIndicators[0].kind, 'z5');
  assert.deepEqual(viewFor(state, me).doraIndicators[0].kind, 'z5');
  assert.equal(doraOf(31), 32);
  assertIntact(state);
});

test('禁牌：その牌ではロンできない。使った人の次の手番で切れる', () => {
  const { state, me, next } = setup('shihaisha');
  use(state, me, 'kinpai', { kind: kindIndex('s5') });
  assert.equal(state.roundEffects.bannedKind, kindIndex('s5'));
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  setHand(state, me, TENPAI);
  const d = state.players[next];
  setKinds(state, [d.drawn], parseKinds('5s'));
  applyAction(state, next, { type: 'discard', tileId: d.drawn.id });
  assert.ok(!legalActions(state, me).some((a) => a.type === 'ron'), '禁牌ではロンできない');
  passAll(state);
  while (state.turn !== me) {
    applyAction(state, state.turn, { type: 'discard', tileId: state.players[state.turn].drawn.id });
    passAll(state);
  }
  assert.equal(state.roundEffects.bannedKind, null);
});

test('時止め：打牌の後、鳴きもロンも受けずにもう一度自分の手番', () => {
  const { state, me, next } = setup('shihaisha');
  use(state, me, 'tokitome');
  // 下家がロンできる牌を切っても受付は開かない
  setHand(state, next, TENPAI);
  setKinds(state, [state.players[me].drawn], parseKinds('5s'));
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  assert.equal(state.phase, 'TURN');
  assert.equal(state.turn, me);
  assert.ok(state.players[me].drawn);
  assert.equal(state.roundEffects.extraTurn, null);
  assertIntact(state);
});

// ---------- 予言者 ----------

test('千里眼：次の自分のツモ牌が自分にだけ見える', () => {
  const { state, me, next } = setup('yogensha');
  assert.equal(viewFor(state, me).peek.id, state.wall[3].id);
  assert.equal(viewFor(state, next).peek, null);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  // 下家の手番中：自分のツモは3人後
  assert.equal(viewFor(state, me).peek.id, state.wall[2].id);
});

test('透視：相手の手牌は使った本人にだけ届く', () => {
  const { state, me, next, across } = setup('yogensha');
  const events = use(state, me, 'toushi', { target: next });
  const mine = eventsFor(events, me).find((e) => e.type === 'info');
  assert.equal(mine.tiles.length, 13);
  assert.ok(!eventsFor(events, across).some((e) => e.type === 'info'));
  assert.ok(!eventsFor(events, next).some((e) => e.type === 'info'));
  assert.ok(eventsFor(events, across).some((e) => e.type === 'ability' && e.id === 'toushi'), '発動は全員に見える');
});

test('召喚：指定した牌が次の自分のツモになる', () => {
  const { state, me } = setup('yogensha');
  const want = kindIndex(state.wall[20].kind);
  use(state, me, 'shoukan', { kind: want });
  assert.equal(kindIndex(state.wall[3].kind), want);
  assertIntact(state);
});

test('召喚：山に無ければ不発で、回数は戻らない', () => {
  const { state, me } = setup('yogensha');
  const k = kindIndex('z7');
  // 中を山から全部どかす
  const others = [...state.deadWall.uraIndicators, ...state.deadWall.rinshan];
  state.wall.filter((t) => t.kind === 'z7').forEach((t, i) => {
    for (const key of ['kind', 'origKind', 'red']) [t[key], others[i][key]] = [others[i][key], t[key]];
  });
  if (state.wall.some((t) => t.kind === 'z7')) return; // 入れ替え先も中だった場合は対象外
  const events = use(state, me, 'shoukan', { kind: k });
  assert.ok(events.some((e) => e.type === 'notice' && e.text.includes('不発')));
  assert.equal(state.players[me].usesLeft, 1);
});

test('運命改変：山の上10枚を好きな順に並べ替える', () => {
  const { state, me } = setup('yogensha');
  const top = state.wall.slice(0, 10).map((t) => t.id);
  use(state, me, 'unmeikaihen');
  assert.equal(state.phase, 'ARRANGE');
  const act = legalActions(state, me)[0];
  assert.equal(act.tiles.length, 10);
  const order = [...top].reverse();
  applyAction(state, me, { type: 'arrange', order });
  assert.deepEqual(state.wall.slice(0, 10).map((t) => t.id), order);
  assert.equal(state.phase, 'TURN');
  assertIntact(state);
});

test('運命改変：山にない牌を混ぜた並べ替えは弾く', () => {
  const { state, me } = setup('yogensha');
  const top = state.wall.slice(0, 10).map((t) => t.id);
  use(state, me, 'unmeikaihen');
  top[0] = state.players[me].hand[0].id;
  assert.throws(() => applyAction(state, me, { type: 'arrange', order: top }));
});

// ---------- 博徒 ----------

test('一か八か：リーチしていなくても裏ドラが乗る', () => {
  const { state, me } = setup('bakuto');
  // 裏ドラ表示牌を8萬にする（ドラは9萬＝雀頭）
  plainTsumo(state, me, { ura: '8m' });
  const w = state.result.wins[0];
  assert.ok(w.yaku.some(([n, han]) => n === '裏ドラ' && han === 2));
});

test('倍プッシュ：この局の点数移動が2倍、重ねて最大4倍', () => {
  const { state, me, seats } = setup('bakuto');
  use(state, me, 'baipush');
  assert.equal(state.roundEffects.scoreMultiplier, 2);
  plainTsumo(state, me);
  for (const s of seats) assert.equal(state.result.deltas[s], -1400); // 700オールの2倍
});

test('ドラ爆弾：ドラ表示牌が2枚増える', () => {
  const { state, me } = setup('bakuto');
  use(state, me, 'dorabakudan');
  assert.equal(state.doraRevealed, 3);
  assert.equal(viewFor(state, me).doraIndicators.length, 3);
});

test('オールイン成功：和了れば点数3倍', () => {
  const { state, me, seats } = setup('bakuto', [null, null, null], { skipStart: false });
  assert.equal(state.phase, 'START');
  use(state, me, 'allin');
  assert.equal(state.phase, 'TURN');
  plainTsumo(state, me);
  for (const s of seats) assert.equal(state.result.deltas[s], -2100);
});

test('オールイン失敗：和了れなければ他の3人に3000点ずつ払う', () => {
  const { state, me, seats } = setup('bakuto', [null, null, null], { skipStart: false });
  use(state, me, 'allin');
  for (const p of state.players) setHand(state, p.seat, GARBAGE);
  drainWall(state);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  assert.equal(state.result.deltas[me], -9000);
  for (const s of seats) assert.equal(state.result.deltas[s], 3000);
});

// ---------- 守護者 ----------

// 守護者（親）が下家に放銃する状況。リアクション受付で止まる。
function dealIn(state, me, winner) {
  setHand(state, winner, TENPAI);
  const p = state.players[me];
  setKinds(state, [p.drawn], parseKinds('5s'));
  applyAction(state, me, { type: 'discard', tileId: p.drawn.id });
  for (const s of Object.keys(state.pending.options).map(Number)) {
    if (!state.pending || state.pending.kind !== 'call') break;
    applyAction(state, s, { type: s === winner ? 'ron' : 'pass' });
  }
}

test('鉄壁：失点が4分の3になる', () => {
  const { state, me, next } = setup('shugosha');
  setKinds(state, [state.deadWall.doraIndicators[0]], parseKinds('1z'));
  dealIn(state, me, next);
  assert.equal(state.phase, 'REACTION');
  applyAction(state, me, { type: 'pass' });
  // 断么九・平和 2翻30符 子ロン2000 → 1500
  assert.equal(state.result.deltas[me], -1500);
  assert.equal(state.result.deltas[next], 1500);
  assertIntact(state);
});

test('反射：支払いを和了者以外の誰かに押し付ける', () => {
  const { state, me, next } = setup('shugosha');
  setKinds(state, [state.deadWall.doraIndicators[0]], parseKinds('1z'));
  dealIn(state, me, next);
  use(state, me, 'hansha');
  assert.equal(state.phase, 'ROUND_END');
  assert.equal(state.result.deltas[me], 0);
  assert.equal(state.result.deltas[next], 2000);
  assert.equal(state.result.deltas.filter((d) => d === -2000).length, 1);
});

test('見切り：ロンが無効になり、相手は同巡フリテンで対局は続く', () => {
  const { state, me, next } = setup('shugosha');
  dealIn(state, me, next);
  use(state, me, 'mikiri');
  assert.equal(state.phase, 'TURN');
  assert.equal(state.turn, next);
  assert.equal(state.players[next].tempFuriten, true);
  assert.deepEqual(state.players.map((p) => p.score), [25000, 25000, 25000, 25000]);
  assertIntact(state);
});

test('逆ロン：点数を逆に和了者から受け取る', () => {
  const { state, me, next } = setup('shugosha');
  setKinds(state, [state.deadWall.doraIndicators[0]], parseKinds('1z'));
  dealIn(state, me, next);
  use(state, me, 'gyakuron');
  assert.equal(state.result.deltas[me], 2000);
  assert.equal(state.result.deltas[next], -2000);
  assert.equal(state.players[me].ultimateUsed, true);
});

// ---------- 呪術師 ----------

test('祟り：自分を対象に固有技を使った相手は、残り回数をさらに1回失う', () => {
  const { state, me, next } = setup('jujutsushi', ['yogensha', null, null]);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  use(state, next, 'toushi', { target: me });
  assert.equal(state.players[next].usesLeft, 0);
});

test('呪い牌：持っている間は和了れず、切ると2000点払う', () => {
  const { state, me, next } = setup('jujutsushi');
  const q = state.players[next];
  setHand(state, next, '123m456p789s23s99m');
  use(state, me, 'noroihai', { target: next });
  const cursed = q.hand.find((t) => t.cursedBy === me);
  assert.ok(cursed);
  assert.equal(viewFor(state, next).players[next].hand.find((t) => t.id === cursed.id).cursed, true);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  // ツモ和了の形でも、呪い牌を持っていると和了れない
  setKinds(state, [q.drawn], parseKinds('1s'));
  assert.ok(!legalActions(state, next).some((a) => a.type === 'tsumo'));
  applyAction(state, next, { type: 'discard', tileId: cursed.id });
  assert.equal(q.score, 23000);
  assert.equal(state.players[me].score, 27000);
  assert.equal(cursed.cursedBy, null);
  assertIntact(state);
});

test('沈黙：相手は固有技を使えず、1巡で切れる', () => {
  const { state, me, next } = setup('jujutsushi', ['yogensha', 'bakuto', null]);
  use(state, me, 'chinmoku', { target: next });
  assert.deepEqual(viewFor(state, me).players[next].statuses, ['沈黙']);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  assert.ok(!legalActions(state, next).some((a) => a.type === 'ability'), '沈黙中は能力が出ない');
  while (state.turn !== me || state.pending) {
    if (state.pending) passAll(state);
    else applyAction(state, state.turn, { type: 'discard', tileId: state.players[state.turn].drawn.id });
  }
  assert.deepEqual(state.players[next].statuses, []);
});

test('沈黙中の相手には打ち消しの受付が開かない（打ち消しありの卓）', () => {
  const { state, me, next } = setup('jujutsushi', ['yogensha', null, null], { counter: true });
  use(state, me, 'chinmoku', { target: next });
  state.players[me].usedThisTurn = false;
  applyAction(state, me, { type: 'ability', id: 'noroihai', target: next });
  assert.equal(state.phase, 'TURN', '打ち消せる人がいないので即解決');
});

test('大封印：他の3人が2巡の間、能力を使えない', () => {
  const { state, me, seats } = setup('jujutsushi', ['yogensha', 'bakuto', 'touzoku']);
  use(state, me, 'daifuuin');
  for (const s of seats) assert.ok(state.players[s].statuses.some((x) => x.id === 'silenced'));
  const backToMe = () => {
    do {
      if (state.pending) passAll(state);
      else applyAction(state, state.turn, { type: 'discard', tileId: state.players[state.turn].drawn.id });
    } while (state.turn !== me || state.pending);
  };
  backToMe();
  assert.ok(state.players[seats[0]].statuses.length === 1, '1巡後はまだ封印中');
  backToMe();
  for (const s of seats) assert.deepEqual(state.players[s].statuses, []);
});

// ---------- 共通：回数と打ち消し ----------

test('固有技は1局に2回まで。使い切ると出なくなり、次の局で戻る', () => {
  const { state, me } = setup('yogensha');
  assert.equal(state.players[me].usesLeft, 2);
  assert.equal(viewFor(state, me).players[me].usesLeft, 2);
  use(state, me, 'toushi', { target: (me + 1) % 4 });
  assert.ok(!legalActions(state, me).some((a) => a.type === 'ability' && a.kind !== 'ultimate' && a.id !== 'unmeikaihen'), 'アクティブは1手番に1回まで');
  state.players[me].usedThisTurn = false;
  use(state, me, 'toushi', { target: (me + 1) % 4 });
  assert.equal(state.players[me].usesLeft, 0);
  state.players[me].usedThisTurn = false;
  assert.ok(!legalActions(state, me).some((a) => a.type === 'ability'), '使い切ったら奥義も出ない');
  // 流局させて次の局へ
  for (const p of state.players) setHand(state, p.seat, GARBAGE);
  drainWall(state);
  applyAction(state, me, { type: 'discard', tileId: state.players[me].drawn.id });
  passAll(state);
  nextRound(state);
  assert.equal(state.players[me].usesLeft, 2);
});

test('奥義は回数を1回使い、1対局に1回だけ', () => {
  const { state, me } = setup('bakudanma');
  use(state, me, 'takugaeshi');
  assert.equal(state.players[me].usesLeft, 1);
  assert.equal(state.players[me].ultimateUsed, true);
  assert.ok(!legalActions(state, me).some((a) => a.id === 'takugaeshi'));
});

test('パッシブ（変成）は回数に数えない', () => {
  const { state, me } = setup('renkinjutsushi', [null, null, null], { skipStart: false });
  const t = state.players[me].hand.find((x) => x.kind[0] !== 'z' && Number(x.kind[1]) < 9);
  applyAction(state, me, { type: 'ability', id: 'hensei', tileId: t.id, delta: 1 });
  assert.equal(state.players[me].usesLeft, 2);
});

test('打ち消しは既定で無し：固有技を使っても受付は開かない', () => {
  const { state, me } = setup('renkinjutsushi', ['bakuto', 'touzoku', 'yogensha']);
  const t = state.players[me].hand[0];
  applyAction(state, me, { type: 'ability', id: 'renkin', tileId: t.id, kind: t.kind === 'z7' ? 0 : 33 });
  assert.equal(state.phase, 'TURN');
  assert.equal(state.pending, null);
});

test('打ち消しありの卓：能力は無効、使った側の回数は戻らず、打ち消した側も1回使う', () => {
  const { state, me, next } = setup('renkinjutsushi', ['bakuto', null, null], { counter: true });
  const p = state.players[me];
  const t = p.hand[0];
  const before = t.kind;
  applyAction(state, me, { type: 'ability', id: 'renkin', tileId: t.id, kind: before === 'z7' ? 0 : 33 });
  assert.equal(state.phase, 'COUNTER');
  assert.deepEqual(legalActions(state, next).map((a) => a.type), ['counter', 'pass']);
  applyAction(state, next, { type: 'counter' });
  assert.equal(t.kind, before);
  assert.equal(p.usesLeft, 1);
  assert.equal(state.players[next].usesLeft, 1);
  assert.equal(state.phase, 'TURN');
});

test('打ち消しありの卓：打ち消された奥義は「1対局1回」が減らない', () => {
  const { state, me, next } = setup('renkinjutsushi', ['bakuto', null, null], { counter: true });
  const p = state.players[me];
  applyAction(state, me, { type: 'ability', id: 'bannou', tileId: p.hand[0].id });
  applyAction(state, next, { type: 'counter' });
  assert.equal(p.ultimateUsed, false);
  assert.equal(p.hand[0].wild, false);
});

// ---------- 全体 ----------

test('全能力に名前・説明があり、全キャラが4能力を持つ', () => {
  assert.equal(CHARACTERS.length, 8);
  for (const c of CHARACTERS) {
    assert.equal(c.abilities.length, 4);
    const kinds = c.abilities.map((id) => ABILITIES[id].kind);
    assert.equal(kinds.filter((k) => k === 'passive').length, 1);
    assert.equal(kinds.filter((k) => k === 'ultimate').length, 1);
    for (const id of c.abilities) assert.ok(ABILITIES[id].name && ABILITIES[id].desc);
  }
  assert.equal(Object.keys(ABILITIES).length, 32);
});

test('能力ありのCPU対局：どの時点でも牌136枚・手牌枚数・点数合計が崩れない', () => {
  const used = new Set();
  for (let seed = 1; seed <= 25; seed++) {
    const check = (s) => {
      assertIntact(s);
      const total = s.players.reduce((a, p) => a + p.score, 0) + s.round.kyotaku * 1000;
      assert.equal(total, 100000);
    };
    let n = 0;
    const st = runGame(seed, check, (s) => { if (++n % 5 === 0) check(s); }, { characters: charactersFor(seed) });
    assert.equal(st.phase, 'GAME_END');
    for (const l of st.log) if (l.action.type === 'ability') used.add(l.action.id);
  }
  assert.ok(used.size >= 24, `CPU対局で使われた能力は${used.size}種類`);
});

test('能力ありでも、同じシードなら同じ対局になる', () => {
  const opt = { characters: charactersFor(9) };
  const a = runGame(9, () => {}, () => {}, opt);
  const b = runGame(9, () => {}, () => {}, opt);
  assert.deepEqual(a.log, b.log);
  assert.deepEqual(a.result, b.result);
});
