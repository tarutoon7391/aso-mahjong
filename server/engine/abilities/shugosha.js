// 守護者（カウンター）
import { ceil100, randomPick } from './api.js';

export const teppeki = {
  id: 'teppeki', name: '鉄壁', kind: 'passive', cost: 0,
  desc: '自分の失点が常に4分の3になる',
  hooks: {
    modifyPayments: (ctx, owner) => {
      if (ctx.phase !== 'reduce') return;
      let hit = false;
      for (const p of ctx.payments) {
        if (p.from !== owner) continue;
        p.amount = ceil100(p.amount * 0.75);
        hit = true;
      }
      if (hit) ctx.notes.push('鉄壁：失点が4分の3');
    },
  },
};

// ロンした人以外で、支払いを押し付けられる相手
const scapegoats = (state, seat) => [0, 1, 2, 3].filter((s) => s !== seat && !state.reaction.rons.includes(s));

export const hansha = {
  id: 'hansha', name: '反射', kind: 'reaction', timing: 'RON', cost: 5,
  desc: 'ロンされたとき、支払いを和了者以外のランダムな1人に押し付ける',
  available: (state, seat) => scapegoats(state, seat).length > 0,
  needs: () => [],
  apply: (state, seat) => {
    state.reaction.redirectTo = randomPick(state, scapegoats(state, seat));
  },
};

export const mikiri = {
  id: 'mikiri', name: '見切り', kind: 'reaction', timing: 'RON', cost: 4,
  desc: '自分の捨て牌へのロンを無効にする。相手は同巡フリテン',
  available: () => true,
  needs: () => [],
  apply: (state) => {
    state.reaction.nullify = true;
  },
};

export const gyakuron = {
  id: 'gyakuron', name: '逆ロン', kind: 'ultimate', timing: 'RON', cost: 0,
  desc: 'ロンされたとき、その点数を逆に和了者から受け取る',
  available: () => true,
  needs: () => [],
  apply: (state) => {
    state.reaction.reverse = true;
  },
};
