// 爆弾魔（破壊）
import { opponents, handTouchable, resort, info, randomSample } from './api.js';

export const yuubaku = {
  id: 'yuubaku', name: '誘爆', kind: 'passive',
  desc: '自分に放銃した相手は、次の局に固有技を1回しか使えなくなる',
  hooks: {
    onWin: (ctx, owner) => {
      if (ctx.winner !== owner || ctx.loser === null || ctx.reversed) return;
      ctx.state.nextRoundPenalty[ctx.loser] = 1;
      ctx.notes.push(`誘爆：席${ctx.loser} は次の局、固有技が1回減る`);
    },
  },
};

export const bakuha = {
  id: 'bakuha', name: '爆破', kind: 'active', timing: 'TURN',
  desc: '相手1人の手牌ランダム2枚を、山の上2枚と入れ替える',
  available: (state, seat) => state.wall.length >= 2 &&
    opponents(state, seat, (q) => handTouchable(q) && q.hand.length >= 2).length > 0,
  needs: (state, seat) => [
    { key: 'target', kind: 'seat', text: '誰の手牌を爆破する？', seats: opponents(state, seat, (q) => handTouchable(q) && q.hand.length >= 2) },
  ],
  apply: (state, seat, { target }, api) => {
    const q = state.players[target];
    const out = randomSample(state, q.hand, 2);
    const incoming = [state.wall[0], state.wall[1]];
    out.forEach((t, i) => {
      q.hand[q.hand.indexOf(t)] = incoming[i];
      state.wall[i] = t;
    });
    resort(q);
    api.events.push(info(target, '爆破された：左2枚が山に飛ばされ、右2枚が来た', [...out, ...incoming]));
  },
};

export const riichiyaburi = {
  id: 'riichiyaburi', name: 'リーチ破り', kind: 'active', timing: 'TURN',
  desc: '相手1人のリーチを解除する。リーチ棒は供託に残る',
  available: (state, seat) => opponents(state, seat, (q) => q.riichi && !q.riichiPending).length > 0,
  needs: (state, seat) => [
    { key: 'target', kind: 'seat', text: '誰のリーチを破る？', seats: opponents(state, seat, (q) => q.riichi && !q.riichiPending) },
  ],
  apply: (state, seat, { target }) => {
    const q = state.players[target];
    q.riichi = false;
    q.doubleRiichi = false;
    q.ippatsu = false;
    q.riichiFuriten = false;
  },
};

export const takugaeshi = {
  id: 'takugaeshi', name: '卓返し', kind: 'ultimate', timing: 'TURN',
  desc: '全員の手牌・河・副露・山を回収して配り直す。リーチは解除、点数と供託はそのまま',
  available: () => true,
  needs: () => [],
  apply: (state, seat, params, api) => {
    api.redeal();
  },
  cpuChance: 0.04,
};
