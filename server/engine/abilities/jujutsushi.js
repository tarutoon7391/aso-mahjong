// 呪術師（妨害）
import { closed, opponents, handTouchable, addStatus, info, randomPick } from './api.js';

export const tatari = {
  id: 'tatari', name: '祟り', kind: 'passive',
  desc: '自分を対象に固有技を使った相手は、この局の残り回数をさらに1回失う',
  hooks: {
    onTargeted: (ctx, owner) => {
      if (ctx.target !== owner || ctx.user === owner) return;
      const u = ctx.state.players[ctx.user];
      if (u.usesLeft <= 0) return;
      u.usesLeft -= 1;
      ctx.events.push({ type: 'notice', text: `祟り：席${ctx.user} は固有技の残り回数を1失った` });
    },
  },
};

export const noroihai = {
  id: 'noroihai', name: '呪い牌', kind: 'active', timing: 'TURN',
  desc: '相手1人の手牌ランダム1枚を呪う。持っている間は和了れず、切ると2000点を呪術師に払う。どの牌かは相手に見える',
  available: (state, seat) => opponents(state, seat, (q) => handTouchable(q) && q.hand.some((t) => t.cursedBy === null)).length > 0,
  needs: (state, seat) => [
    { key: 'target', kind: 'seat', text: '誰の牌を呪う？', seats: opponents(state, seat, (q) => handTouchable(q) && q.hand.some((t) => t.cursedBy === null)) },
  ],
  apply: (state, seat, { target }, api) => {
    const q = state.players[target];
    const t = randomPick(state, q.hand.filter((x) => x.cursedBy === null));
    t.cursedBy = seat;
    api.events.push(info(target, '呪い牌：この牌を持っている間は和了れない。切ると2000点払う', [t]));
  },
  hooks: {
    canWin: (ctx) => {
      if (closed(ctx.state.players[ctx.seat]).some((t) => t.cursedBy !== null)) ctx.allowed = false;
    },
    onDiscard: (ctx) => {
      const by = ctx.tile.cursedBy;
      if (by === null || by === undefined) return;
      ctx.tile.cursedBy = null;
      if (by === ctx.seat) return;
      ctx.state.players[ctx.seat].score -= 2000;
      ctx.state.players[by].score += 2000;
      ctx.events.push({ type: 'notice', text: '呪い牌が切られた：2000点の支払い' });
    },
  },
};

export const chinmoku = {
  id: 'chinmoku', name: '沈黙', kind: 'active', timing: 'TURN',
  desc: '相手1人は1巡の間、固有技を使えない',
  available: () => true,
  needs: (state, seat) => [{ key: 'target', kind: 'seat', text: '誰を黙らせる？', seats: opponents(state, seat) }],
  apply: (state, seat, { target }) => {
    addStatus(state, target, 'silenced', '沈黙', seat, 1);
  },
};

export const daifuuin = {
  id: 'daifuuin', name: '大封印', kind: 'ultimate', timing: 'TURN',
  desc: '2巡の間、他の3人は固有技を使えない',
  available: () => true,
  needs: () => [],
  apply: (state, seat) => {
    for (const s of opponents(state, seat)) addStatus(state, s, 'silenced', '封印', seat, 2);
  },
};
