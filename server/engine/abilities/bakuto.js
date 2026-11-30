// 博徒（打点）
export const ichikabachika = {
  id: 'ichikabachika', name: '一か八か', kind: 'passive', cost: 0,
  desc: 'リーチしていなくても、和了時に裏ドラがめくれる',
  hooks: {
    modifyEvalCtx: (ctx, owner) => {
      if (ctx.seat === owner) ctx.eval.forceUra = true;
    },
  },
};

export const baipush = {
  id: 'baipush', name: '倍プッシュ', kind: 'active', timing: 'TURN', cost: 4,
  desc: 'この局の点数移動が全て2倍になる。重ねて最大4倍',
  available: (state) => state.roundEffects.scoreMultiplier < 4,
  needs: () => [],
  apply: (state, seat, params, api) => {
    state.roundEffects.scoreMultiplier = Math.min(4, state.roundEffects.scoreMultiplier * 2);
    api.events.push({ type: 'notice', text: `倍プッシュ：この局の点数移動が${state.roundEffects.scoreMultiplier}倍` });
  },
};

export const dorabakudan = {
  id: 'dorabakudan', name: 'ドラ爆弾', kind: 'active', timing: 'TURN', cost: 4,
  desc: '新しいドラ表示牌を2枚めくる',
  available: (state) => state.doraRevealed < 5,
  needs: () => [],
  apply: (state) => {
    state.doraRevealed = Math.min(5, state.doraRevealed + 2);
  },
};

export const allin = {
  id: 'allin', name: 'オールイン', kind: 'ultimate', timing: 'START', cost: 0,
  desc: '配牌を見た後に宣言する（全員に見える）。この局に自分が和了れば点数3倍、和了れなければ他の3人に3000点ずつ払う',
  available: () => true,
  needs: () => [],
  apply: (state, seat) => {
    state.roundEffects.winMultiplier[seat] = 3;
    state.roundEffects.penalties.push({ seat, each: 3000, label: 'オールイン失敗' });
  },
  cpuChance: 0.12,
};
