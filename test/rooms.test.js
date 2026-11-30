// 部屋と対局進行のテスト（Socket.io なし。send を差し替えて確認する）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/rooms.js';

const FAST = { turn: 50, call: 50, cpu: 0, roundEnd: 0, emptyRoom: 10 };

// 人間役：聞かれたら先頭の「無難な」操作を返すボット
function makeBot(room, token, log) {
  let lastId = null;
  return (to, event, payload) => {
    if (to !== token) return;
    log.push({ event, payload });
    if (event !== 'game:update' || !payload.prompt || payload.prompt.promptId === lastId) return;
    lastId = payload.prompt.promptId;
    const acts = payload.prompt.actions;
    const action = acts.find((a) => a.type === 'tsumo' || a.type === 'ron')
      || acts.find((a) => a.type === 'pass')
      || acts.filter((a) => a.type === 'discard').pop();
    setImmediate(() => room.handleAction(token, { action, promptId: payload.prompt.promptId }));
  };
}

function waitEnd(room) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      if (room.status === 'ended') return resolve();
      if (Date.now() - t0 > 60000) return reject(new Error('対局が終わらない'));
      setTimeout(tick, 20);
    };
    tick();
  });
}

test('人間1人＋CPU3人で東風戦が最後まで進む', async () => {
  const log = [];
  let bot = () => {};
  const room = new Room('1234', { send: (...a) => bot(...a), delays: FAST, seed: 7 });
  bot = makeBot(room, 'human', log);
  room.join('human', 'たろう');
  room.start('human');
  await waitEnd(room);
  room.destroy();

  assert.equal(room.state.phase, 'GAME_END');
  const updates = log.filter((l) => l.event === 'game:update');
  assert.ok(updates.length > 50);

  // 他家の手牌・山の中身は一度も送られていない
  for (const { payload } of updates) {
    const v = payload.view;
    assert.equal(typeof v.wallLeft, 'number');
    assert.equal(v.wall, undefined);
    for (const p of v.players) {
      if (p.seat === v.seat) assert.ok(Array.isArray(p.hand));
      else {
        assert.equal(p.hand, null);
        assert.equal(p.drawn, null);
      }
    }
    for (const e of payload.events) {
      if (e.type === 'draw' && e.seat !== v.seat) assert.equal(e.tile, undefined, '他家のツモ牌は見えない');
    }
  }
});

test('古い promptId の操作は捨てられる', async () => {
  const sent = [];
  const room = new Room('1', { send: (to, event, payload) => sent.push({ to, event, payload }), delays: { ...FAST, turn: 5000, call: 5000, cpu: 5000 }, seed: 3 });
  room.join('a', 'A'); room.join('b', 'B'); room.join('c', 'C'); room.join('d', 'D');
  room.start('a');
  const found = sent.find((s) => s.event === 'game:update' && s.payload.prompt);
  const prompt = { to: found.to, payload: found.payload.prompt };
  const before = room.state.log.length;
  room.handleAction(prompt.to, { action: prompt.payload.actions.find((a) => a.type === 'discard'), promptId: prompt.payload.promptId + 999 });
  assert.equal(room.state.log.length, before);
  room.handleAction(prompt.to, { action: prompt.payload.actions.find((a) => a.type === 'discard'), promptId: prompt.payload.promptId });
  assert.equal(room.state.log.length, before + 1);
  // 同じ返事をもう一度送っても進まない
  room.handleAction(prompt.to, { action: prompt.payload.actions.find((a) => a.type === 'discard'), promptId: prompt.payload.promptId });
  assert.equal(room.state.log.length, before + 1);
  room.destroy();
});

test('時間切れはツモ切り、切断中はCPUが代わりに打つ', async () => {
  const sent = [];
  const room = new Room('2', { send: (to, event, payload) => sent.push({ to, event, payload }), delays: FAST, seed: 5 });
  room.join('a', 'A');
  room.start('a');
  // 何も返事をしなくても時間切れで進む
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(room.state.log.length > 3);
  // 切断しても進み続け、再接続すると今の状態が届く
  room.disconnect('a');
  await new Promise((r) => setTimeout(r, 200));
  const n = sent.length;
  room.join('a');
  assert.ok(sent.slice(n).some((s) => s.event === 'game:update'));
  room.destroy();
});

test('ホスト以外は開始できない・対局中は新しく入れない', () => {
  const room = new Room('3', { send: () => {}, delays: FAST });
  room.join('a', 'A');
  room.join('b', 'B');
  assert.throws(() => room.start('b'));
  room.start('a');
  assert.throws(() => room.join('z', 'Z'));
  room.destroy();
});
