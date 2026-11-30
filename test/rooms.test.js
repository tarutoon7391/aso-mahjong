// 部屋と対局進行のテスト（Socket.io なし。send を差し替えて確認する）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/rooms.js';

const FAST = { turn: 50, call: 50, counter: 30, reaction: 30, start: 30, arrange: 30, cpu: 0, roundEnd: 0, emptyRoom: 10 };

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
      || acts.filter((a) => a.type === 'discard').pop()
      || acts[0];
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
  const slow = Object.fromEntries(Object.keys(FAST).map((k) => [k, 5000]));
  const room = new Room('1', { send: (to, event, payload) => sent.push({ to, event, payload }), delays: slow, seed: 3 });
  try {
    room.join('a', 'A'); room.join('b', 'B'); room.join('c', 'C'); room.join('d', 'D');
    room.start('a');
    // 局開始時の受付が開いていれば全員パスで閉じる
    while (room.state.pending) {
      for (const m of room.members) {
        const cur = room.prompts[m.seat];
        if (cur) room.handleAction(m.token, { action: { type: 'pass' }, promptId: cur.id });
      }
    }
    const seat = room.state.turn;
    const m = room.bySeat(seat);
    const prompt = room.prompts[seat];
    const discard = prompt.actions.find((a) => a.type === 'discard');
    const before = room.state.log.length;
    room.handleAction(m.token, { action: discard, promptId: prompt.id + 999 });
    assert.equal(room.state.log.length, before);
    room.handleAction(m.token, { action: discard, promptId: prompt.id });
    assert.equal(room.state.log.length, before + 1);
    // 同じ返事をもう一度送っても進まない
    room.handleAction(m.token, { action: discard, promptId: prompt.id });
    assert.equal(room.state.log.length, before + 1);
  } finally {
    room.destroy();
  }
});

test('時間切れはツモ切り、切断中はCPUが代わりに打つ', async () => {
  const sent = [];
  const room = new Room('2', { send: (to, event, payload) => sent.push({ to, event, payload }), delays: FAST, seed: 5 });
  try {
    room.join('a', 'A');
    room.start('a');
    // 何も返事をしなくても時間切れで進む
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(room.state.log.length > 3);
    // 切断しても進み続け、再接続すると今の状態が届く
    room.disconnect('a');
    await new Promise((r) => setTimeout(r, 200));
    const n = sent.length;
    room.join('a');
    assert.ok(sent.slice(n).some((s) => s.event === 'game:update'));
  } finally {
    room.destroy();
  }
});

test('キャラ選択：選んだキャラで対局が始まり、CPUにもキャラが付く', () => {
  const room = new Room('4', { send: () => {}, delays: FAST, seed: 1 });
  try {
    room.join('a', 'A');
    room.configure('a', { characterId: 'bakuto' });
    assert.throws(() => room.configure('a', { characterId: 'nobody' }));
    room.start('a');
    const seat = room.member('a').seat;
    assert.equal(room.state.players[seat].characterId, 'bakuto');
    for (const p of room.state.players) assert.ok(p.characterId);
  } finally {
    room.destroy();
  }
});

test('ホスト以外は開始できない・対局中は新しく入れない', () => {
  const room = new Room('3', { send: () => {}, delays: FAST });
  try {
    room.join('a', 'A');
    room.join('b', 'B');
    assert.throws(() => room.start('b'));
    room.start('a');
    assert.throws(() => room.join('z', 'Z'));
  } finally {
    room.destroy();
  }
});
