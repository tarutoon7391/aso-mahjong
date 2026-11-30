// 能力の実装が使う小道具。game.js には依存しない。
import { kindIndex, indexKind, sortTiles, kindName } from '../tiles.js';
import { int, shuffle } from '../rng.js';

export { kindIndex, indexKind, kindName };

export const pub = (t) => ({
  id: t.id, kind: t.kind, red: t.red, wild: !!t.wild, cursed: t.cursedBy !== null && t.cursedBy !== undefined,
});

// 門前部分（手牌＋ツモ牌）
export const closed = (p) => (p.drawn ? [...p.hand, p.drawn] : p.hand);

export const findClosed = (p, id) => closed(p).find((t) => t.id === id);

// 門前部分の牌 oldId を newTile に差し替えて、抜いた牌を返す
export function replaceInClosed(p, oldId, newTile) {
  let old;
  if (p.drawn && p.drawn.id === oldId) {
    old = p.drawn;
    p.drawn = newTile;
  } else {
    const i = p.hand.findIndex((t) => t.id === oldId);
    old = p.hand[i];
    p.hand[i] = newTile;
    sortTiles(p.hand);
  }
  return old;
}

export const resort = (p) => sortTiles(p.hand);

// 牌の種類を書き換える（赤は消える）
export function transform(tile, k) {
  tile.kind = indexKind(k);
  tile.red = false;
}

// 条件に合う他家の席
export function opponents(state, seat, pred = () => true) {
  return [0, 1, 2, 3].filter((s) => s !== seat && pred(state.players[s], s));
}

// 手牌を他人の能力で変えられる相手（リーチしていない・手牌がある）
export const handTouchable = (p) => !p.riichi && p.hand.length > 0;

// その席が次にツモる牌の、山の中での位置（鳴きが入らない前提）
export function nextDrawIndex(state, seat) {
  const nextDrawer = state.pending && state.pending.discarder !== undefined
    ? (state.pending.discarder + 1) % 4
    : (state.turn + 1) % 4;
  return (seat - nextDrawer + 4) % 4;
}

// 期限付きの効果。seat の手番が turns 回始まったら切れる。
export function addTimed(state, entry) {
  state.timed.push(entry);
}

export function addStatus(state, target, id, label, bySeat, turns) {
  const p = state.players[target];
  p.statuses = p.statuses.filter((s) => s.id !== id);
  p.statuses.push({ id, label, by: bySeat });
  state.timed = state.timed.filter((t) => !(t.type === 'status' && t.target === target && t.id === id));
  addTimed(state, { type: 'status', target, id, seat: bySeat, turnsLeft: turns });
}

// 本人だけに見せるお知らせ
export const info = (to, text, tiles = null) => ({ type: 'info', to, text, tiles: tiles ? tiles.map(pub) : undefined });
// 全員に見せるお知らせ
export const notice = (text, tiles = null) => ({ type: 'notice', text, tiles: tiles ? tiles.map(pub) : undefined });

export const randomInt = (state, n) => int(state.rng, n);
export const randomPick = (state, arr) => arr[int(state.rng, arr.length)];
export const randomSample = (state, arr, n) => shuffle(state.rng, [...arr]).slice(0, n);

export const ceil100 = (n) => Math.ceil(n / 100) * 100;
