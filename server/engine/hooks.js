// フックの呼び出しと、期限付き効果の管理。
// 能力は「決まったタイミングで決まった関数が呼ばれる」だけで動く。エンジン本体は能力IDで分岐しない。
import { abilitiesOf } from './abilities/index.js';

// 卓にいる全員の能力のうち、name のフックを持つものを順に呼ぶ。ctx は書き換えてよい。
export function runHooks(state, name, ctx) {
  ctx.state = state;
  for (const p of state.players) {
    for (const a of abilitiesOf(p.characterId)) {
      const fn = a.hooks && a.hooks[name];
      if (fn) fn(ctx, p.seat);
    }
  }
  return ctx;
}

export const isSilenced = (state, seat) => state.players[seat].statuses.some((s) => s.id === 'silenced');

// seat の手番が始まるたびに呼ぶ。期限が来た効果を外す。
export function tickTimed(state, seat) {
  state.timed = state.timed.filter((t) => {
    if (t.seat !== seat) return true;
    t.turnsLeft -= 1;
    if (t.turnsLeft > 0) return true;
    if (t.type === 'status') {
      const p = state.players[t.target];
      p.statuses = p.statuses.filter((s) => s.id !== t.id);
    } else if (t.type === 'bannedKind') {
      state.roundEffects.bannedKind = null;
    }
    return false;
  });
}

export const freshRoundEffects = () => ({
  scoreMultiplier: 1,   // この局の点数移動の倍率
  winMultiplier: {},    // 席ごとの和了点の倍率
  penalties: [],        // 局の終わりに、和了れなかった人が払う罰（{ seat, each, label }）
  bannedKind: null,     // 和了れず鳴けない牌の種類
  extraTurn: null,      // 次の打牌の後、もう一度手番を行う席
});
