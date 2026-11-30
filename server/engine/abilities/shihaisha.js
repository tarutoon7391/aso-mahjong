// 支配者（場操作）
import { pub, addTimed, kindName, indexKind } from './api.js';

export const ounotoribun = {
  id: 'ounotoribun', name: '王の取り分', kind: 'passive', cost: 0,
  desc: '流局時、ノーテンでもテンパイ扱いになる',
  hooks: {
    modifyTenpai: (ctx, owner) => {
      if (!ctx.tenpai.includes(owner)) {
        ctx.tenpai.push(owner);
        ctx.notes.push('王の取り分：ノーテンでもテンパイ扱い');
      }
    },
  },
};

export const dorashitei = {
  id: 'dorashitei', name: 'ドラ指定', kind: 'active', timing: 'TURN', cost: 4,
  desc: 'ドラ表示牌1枚を好きな牌に書き換える',
  available: () => true,
  needs: (state) => [
    {
      key: 'index', kind: 'choice', text: 'どのドラ表示牌を書き換える？',
      choices: state.deadWall.doraIndicators.slice(0, state.doraRevealed).map((t, i) => ({ value: i, tile: pub(t), label: `${i + 1}枚目` })),
    },
    { key: 'kind', kind: 'tileKind', text: '何の牌に書き換える？（ドラはその次の牌）' },
  ],
  apply: (state, seat, { index, kind }, api) => {
    const t = state.deadWall.doraIndicators[index];
    t.kind = indexKind(kind);
    t.red = false;
    api.events.push({ type: 'notice', text: 'ドラ表示牌が書き換えられた', tiles: [pub(t)] });
  },
};

export const kinpai = {
  id: 'kinpai', name: '禁牌', kind: 'active', timing: 'TURN', cost: 3,
  desc: '牌の種類を1つ指定。1巡の間、誰もその牌で和了れず鳴けない（切ることはできる）',
  available: () => true,
  needs: () => [{ key: 'kind', kind: 'tileKind', text: 'どの牌を禁じる？' }],
  apply: (state, seat, { kind }, api) => {
    state.roundEffects.bannedKind = kind;
    state.timed = state.timed.filter((t) => t.type !== 'bannedKind');
    addTimed(state, { type: 'bannedKind', seat, turnsLeft: 1 });
    api.events.push({ type: 'notice', text: `禁牌：${kindName(kind)} では和了れず、鳴けない` });
  },
  hooks: {
    canWin: (ctx) => {
      if (ctx.state.roundEffects.bannedKind === ctx.winKind) ctx.allowed = false;
    },
    filterCalls: (ctx) => {
      if (ctx.state.roundEffects.bannedKind !== ctx.kind) return;
      ctx.actions = ctx.actions.filter((a) => a.type === 'ron' || a.type === 'pass');
    },
  },
};

export const tokitome = {
  id: 'tokitome', name: '時止め', kind: 'ultimate', timing: 'TURN', cost: 0,
  desc: '自分の打牌に鳴きもロンも受け付けず、続けてもう一度自分の手番を行う',
  available: (state) => state.wall.length > 0,
  needs: () => [],
  apply: (state, seat) => {
    state.roundEffects.extraTurn = seat;
  },
};
