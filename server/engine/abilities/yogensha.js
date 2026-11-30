// 予言者（山操作）
import { pub, opponents, nextDrawIndex, kindIndex, kindName, info } from './api.js';

// 自分が次にツモる牌の位置。自分の手番中は一巡先（他の3人が引いた後）。
function myNextIndex(state, seat) {
  if (state.turn === seat && !state.pending) return 3;
  return nextDrawIndex(state, seat);
}

export const senrigan = {
  id: 'senrigan', name: '千里眼', kind: 'passive', cost: 0,
  desc: '次の自分のツモ牌が常に見える',
  hooks: {
    modifyView: (ctx, owner) => {
      if (ctx.seat !== owner) return;
      const t = ctx.state.wall[myNextIndex(ctx.state, owner)];
      if (t) ctx.view.peek = pub(t);
    },
  },
};

export const toushi = {
  id: 'toushi', name: '透視', kind: 'active', timing: 'TURN', cost: 3,
  desc: '相手1人の手牌を全て見る（その瞬間の状態）',
  available: () => true,
  needs: (state, seat) => [{ key: 'target', kind: 'seat', text: '誰の手牌を見る？', seats: opponents(state, seat) }],
  apply: (state, seat, { target }, api) => {
    api.events.push(info(seat, `透視：席${target} の手牌`, state.players[target].hand));
  },
};

export const shoukan = {
  id: 'shoukan', name: '召喚', kind: 'active', timing: 'TURN', cost: 5,
  desc: '牌の種類を指定。山にあれば次の自分のツモがその牌になる。無ければ不発で気は戻らない',
  available: (state) => state.wall.length >= 4,
  needs: () => [{ key: 'kind', kind: 'tileKind', text: 'どの牌を呼ぶ？' }],
  apply: (state, seat, { kind }, api) => {
    const at = myNextIndex(state, seat);
    const from = state.wall.findIndex((t) => kindIndex(t.kind) === kind);
    if (from < 0 || at >= state.wall.length) {
      api.events.push({ type: 'notice', text: '召喚は不発に終わった' });
      return;
    }
    [state.wall[at], state.wall[from]] = [state.wall[from], state.wall[at]];
    api.events.push(info(seat, `召喚：次のツモが ${kindName(kind)} になった`));
  },
  cpuParams: (state, seat) => {
    const hand = state.players[seat].hand;
    return hand.length ? { kind: kindIndex(hand[Math.floor(hand.length / 2)].kind) } : null;
  },
};

export const unmeikaihen = {
  id: 'unmeikaihen', name: '運命改変', kind: 'ultimate', timing: 'TURN', cost: 0,
  desc: '山の上10枚を見て、好きな順に並べ替える',
  available: (state) => state.wall.length >= 2,
  needs: () => [],
  apply: (state, seat, params, api) => {
    api.askArrange(Math.min(10, state.wall.length));
  },
};
