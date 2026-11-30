// 錬金術師（牌変化）
import { closed, findClosed, transform, kindIndex, kindName, info, resort } from './api.js';

const ownTiles = (p, pred = () => true) => closed(p).filter(pred).map((t) => t.id);

// CPU用：一番浮いている牌を、手牌にある別の牌と同じ種類に変える
function cpuPairUp(state, seat) {
  const p = state.players[seat];
  const tiles = closed(p).filter((t) => !t.wild);
  const count = (k) => tiles.filter((t) => t.kind === k).length;
  const lonely = tiles.filter((t) => count(t.kind) === 1);
  if (lonely.length < 2) return null;
  return { from: lonely[0], to: lonely[1] };
}

export const hensei = {
  id: 'hensei', name: '変成', kind: 'passive', timing: 'START', manual: true, cost: 0,
  desc: '各局の配牌後に1回、手牌1枚を数字が±1の牌に変えられる（字牌は不可）',
  available: (state, seat) => state.players[seat].hand.some((t) => t.kind[0] !== 'z'),
  needs: (state, seat) => [
    { key: 'tileId', kind: 'ownTile', text: '変える牌を選ぶ', tileIds: ownTiles(state.players[seat], (t) => t.kind[0] !== 'z') },
    { key: 'delta', kind: 'choice', text: '数字をどちらに動かす？', choices: [{ value: 1, label: '＋1' }, { value: -1, label: '−1' }] },
  ],
  validate: (state, seat, { tileId, delta }) => {
    const t = findClosed(state.players[seat], tileId);
    const n = Number(t.kind[1]) + delta;
    return n >= 1 && n <= 9;
  },
  apply: (state, seat, { tileId, delta }, api) => {
    const p = state.players[seat];
    const t = findClosed(p, tileId);
    transform(t, kindIndex(t.kind) + delta);
    resort(p);
    api.events.push(info(seat, '変成：牌を変えた', [t]));
  },
};

export const renkin = {
  id: 'renkin', name: '錬金', kind: 'active', timing: 'TURN', cost: 5,
  desc: '手牌1枚を好きな牌に変える',
  available: (state, seat) => !state.players[seat].riichi,
  needs: (state, seat) => [
    { key: 'tileId', kind: 'ownTile', text: '変える牌を選ぶ', tileIds: ownTiles(state.players[seat], (t) => !t.wild) },
    { key: 'kind', kind: 'tileKind', text: '何の牌にする？' },
  ],
  apply: (state, seat, { tileId, kind }, api) => {
    const p = state.players[seat];
    const t = findClosed(p, tileId);
    transform(t, kind);
    resort(p);
    api.events.push(info(seat, `錬金：${kindName(kind)} に変えた`, [t]));
  },
  cpuParams: (state, seat) => {
    const c = cpuPairUp(state, seat);
    return c && { tileId: c.from.id, kind: kindIndex(c.to.kind) };
  },
};

export const fukusei = {
  id: 'fukusei', name: '複製', kind: 'active', timing: 'TURN', cost: 3,
  desc: '手牌1枚を、手牌の別の1枚と同じ牌に変える',
  available: (state, seat) => !state.players[seat].riichi,
  needs: (state, seat) => [
    { key: 'tileId', kind: 'ownTile', text: '変える牌を選ぶ', tileIds: ownTiles(state.players[seat], (t) => !t.wild) },
    { key: 'sourceId', kind: 'ownTile', text: 'どの牌と同じにする？', tileIds: ownTiles(state.players[seat], (t) => !t.wild) },
  ],
  validate: (state, seat, { tileId, sourceId }) => tileId !== sourceId,
  apply: (state, seat, { tileId, sourceId }, api) => {
    const p = state.players[seat];
    const t = findClosed(p, tileId);
    const src = findClosed(p, sourceId);
    transform(t, kindIndex(src.kind));
    resort(p);
    api.events.push(info(seat, '複製：牌を変えた', [t]));
  },
  cpuParams: (state, seat) => {
    const c = cpuPairUp(state, seat);
    return c && { tileId: c.from.id, sourceId: c.to.id };
  },
};

export const bannou = {
  id: 'bannou', name: '万能牌', kind: 'ultimate', timing: 'TURN', cost: 0,
  desc: '手牌1枚を万能牌（どの牌としても使える）にする',
  available: (state, seat) => {
    const p = state.players[seat];
    return !p.riichi && closed(p).filter((t) => t.wild).length < 2;
  },
  needs: (state, seat) => [
    { key: 'tileId', kind: 'ownTile', text: '万能牌にする牌を選ぶ', tileIds: ownTiles(state.players[seat], (t) => !t.wild) },
  ],
  apply: (state, seat, { tileId }, api) => {
    const t = findClosed(state.players[seat], tileId);
    t.wild = true;
    t.red = false;
    api.events.push(info(seat, '万能牌：この牌がどの牌としても使えるようになった', [t]));
  },
  cpuParams: (state, seat) => {
    const c = cpuPairUp(state, seat);
    return c && { tileId: c.from.id };
  },
};
