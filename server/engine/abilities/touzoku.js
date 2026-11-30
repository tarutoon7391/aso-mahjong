// 盗賊（強奪）
import { closed, findClosed, replaceInClosed, opponents, handTouchable, resort, info, randomPick, pub } from './api.js';

const ownIds = (p) => closed(p).map((t) => t.id);

export const suri = {
  id: 'suri', name: 'スリ', kind: 'passive', cost: 0,
  desc: '自分が和了すると、支払った人から追加で1000点ずつ奪う',
  hooks: {
    modifyPayments: (ctx, owner) => {
      if (ctx.phase !== 'extra' || ctx.win.seat !== owner) return;
      const payers = [...new Set(ctx.payments.filter((p) => p.to === owner).map((p) => p.from))];
      for (const from of payers) ctx.payments.push({ from, to: owner, amount: 1000 });
      if (payers.length) ctx.notes.push('スリ：支払った人から追加で1000点');
    },
  },
};

export const kawahiroi = {
  id: 'kawahiroi', name: '河拾い', kind: 'active', timing: 'TURN', cost: 3,
  desc: '誰かの河から好きな1枚を取り、手牌1枚をその河に置く。鳴き扱いにならない',
  available: (state, seat) => !state.players[seat].riichi && state.players.some((p) => p.river.length > 0),
  needs: (state, seat) => [
    {
      key: 'riverTileId', kind: 'choice', text: '河から取る牌を選ぶ',
      choices: state.players.flatMap((p) => p.river.map((r) => ({ value: r.tile.id, tile: pub(r.tile), label: `席${p.seat}` }))),
    },
    { key: 'tileId', kind: 'ownTile', text: '代わりに河へ置く牌を選ぶ', tileIds: ownIds(state.players[seat]) },
  ],
  apply: (state, seat, { riverTileId, tileId }, api) => {
    const p = state.players[seat];
    for (const q of state.players) {
      const entry = q.river.find((r) => r.tile.id === riverTileId);
      if (!entry) continue;
      const taken = entry.tile;
      entry.tile = replaceInClosed(p, tileId, taken);
      resort(p);
      api.events.push({ type: 'notice', text: '河拾い：河の牌が入れ替わった', tiles: [pub(taken), pub(entry.tile)] });
      return;
    }
  },
};

export const goudatsu = {
  id: 'goudatsu', name: '強奪', kind: 'active', timing: 'TURN', cost: 4,
  desc: '相手1人の手牌からランダム1枚を奪い、自分が選んだ1枚を渡す',
  available: (state, seat) => !state.players[seat].riichi && opponents(state, seat, handTouchable).length > 0,
  needs: (state, seat) => [
    { key: 'target', kind: 'seat', text: '誰から奪う？', seats: opponents(state, seat, handTouchable) },
    { key: 'tileId', kind: 'ownTile', text: '相手に渡す牌を選ぶ', tileIds: ownIds(state.players[seat]) },
  ],
  apply: (state, seat, { target, tileId }, api) => {
    const p = state.players[seat];
    const q = state.players[target];
    const stolen = randomPick(state, q.hand);
    const given = replaceInClosed(p, tileId, stolen);
    q.hand[q.hand.indexOf(stolen)] = given;
    resort(p);
    resort(q);
    api.events.push(info(seat, '強奪：この牌を奪った', [stolen]));
    api.events.push(info(target, '強奪された：左の牌を奪われ、右の牌を渡された', [stolen, given]));
  },
};

export const oodorobou = {
  id: 'oodorobou', name: '大泥棒', kind: 'ultimate', timing: 'TURN', cost: 0,
  desc: '相手1人と手牌を丸ごと交換する。どちらかが副露かリーチをしていると使えない',
  available: (state, seat) => {
    const p = state.players[seat];
    return !p.riichi && p.melds.length === 0 && !!p.drawn &&
      opponents(state, seat, (q) => !q.riichi && q.melds.length === 0).length > 0;
  },
  needs: (state, seat) => [
    { key: 'target', kind: 'seat', text: '誰と手牌を交換する？', seats: opponents(state, seat, (q) => !q.riichi && q.melds.length === 0) },
  ],
  apply: (state, seat, { target }, api) => {
    const p = state.players[seat];
    const q = state.players[target];
    // ツモ牌は手元に残し、13枚同士を入れ替える
    [p.hand, q.hand] = [q.hand, p.hand];
    resort(p);
    resort(q);
    api.events.push(info(target, '大泥棒：手牌を丸ごと交換された'));
  },
};
