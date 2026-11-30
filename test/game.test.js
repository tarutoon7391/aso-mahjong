// 局進行のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions, applyAction, allTiles } from '../server/engine/game.js';
import { runGame } from '../scripts/sim.js';

function assertTilesIntact(state) {
  const ids = allTiles(state).map((t) => t.id).sort((a, b) => a - b);
  assert.equal(ids.length, 136, '牌は136枚');
  for (let i = 0; i < 136; i++) assert.equal(ids[i], i, '重複も欠けもない');
}

test('配牌直後：全員13枚、親だけツモ牌を持つ', () => {
  const state = createGame(1);
  for (const p of state.players) assert.equal(p.hand.length, 13);
  assert.ok(state.players[state.dealer].drawn);
  assert.equal(state.phase, 'TURN');
  assert.equal(state.turn, state.dealer);
  assert.equal(state.wall.length, 136 - 14 - 52 - 1);
  assertTilesIntact(state);
});

test('同じシードなら全く同じ対局になる', () => {
  const a = runGame(42);
  const b = runGame(42);
  assert.deepEqual(a.log, b.log);
  assert.deepEqual(a.result, b.result);
  const c = runGame(43);
  assert.notDeepEqual(a.log, c.log);
});

test('対局中ずっと牌の実体は136個で重複も欠けもない（複数シード）', () => {
  for (let seed = 1; seed <= 20; seed++) {
    let steps = 0;
    const state = runGame(seed, assertTilesIntact, (s) => {
      if (++steps % 7 === 0) assertTilesIntact(s);
    });
    assert.equal(state.phase, 'GAME_END');
  }
});

test('点数の合計は供託を含めて常に10万点', () => {
  for (let seed = 1; seed <= 20; seed++) {
    runGame(seed, (s) => {
      const total = s.players.reduce((sum, p) => sum + p.score, 0) + s.round.kyotaku * 1000;
      assert.equal(total, 100000);
    });
  }
});

test('合法手に無い操作はエラーになる', () => {
  const state = createGame(5);
  const other = (state.turn + 1) % 4;
  // 手番でない人の打牌
  assert.throws(() => applyAction(state, other, { type: 'discard', tileId: state.players[other].hand[0].id }));
  // 持っていない牌の打牌
  const notMine = state.players[other].hand[0].id;
  assert.throws(() => applyAction(state, state.turn, { type: 'discard', tileId: notMine }));
  // 和了れないのにツモ宣言（合法手に無いときだけ確認）
  if (!legalActions(state, state.turn).some((a) => a.type === 'tsumo')) {
    assert.throws(() => applyAction(state, state.turn, { type: 'tsumo' }));
  }
  // 存在しない操作
  assert.throws(() => applyAction(state, state.turn, { type: 'cheat' }));
});

test('打牌すると次の人の手番になるか、鳴きの受付になる', () => {
  const state = createGame(3);
  const seat = state.turn;
  const tile = state.players[seat].drawn;
  applyAction(state, seat, { type: 'discard', tileId: tile.id });
  assert.equal(state.players[seat].river.length + state.players.reduce((n, p) => n + p.melds.length, 0) >= 1, true);
  assert.ok(state.phase === 'CALL' || (state.phase === 'TURN' && state.turn === (seat + 1) % 4));
});

test('東風戦は最後まで進んで順位が出る', () => {
  const state = runGame(11);
  assert.equal(state.result.type, 'gameEnd');
  assert.equal(state.result.ranking.length, 4);
  const scores = state.result.ranking.map((r) => r.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
});
