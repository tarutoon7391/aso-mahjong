// 簡易CPU。人間と同じく legalActions の中から選ぶだけ。
// 方針：和了れるなら和了る / テンパイしたらリーチ / 向聴数が下がる牌を切る / 鳴かない
import { legalActions } from './engine/game.js';
import { kindIndex, tilesToCounts, isYaochu } from './engine/tiles.js';
import { shanten, waits } from './engine/shanten.js';
import { createRng, next, pick } from './engine/rng.js';
import { ABILITIES } from './engine/abilities/index.js';

function closedTiles(p) {
  return p.drawn ? [...p.hand, p.drawn] : p.hand;
}

// 向聴数は同じ形を何度も計算するのでキャッシュする
const cache = new Map();
function cachedShanten(counts, meldCount) {
  const key = counts.join('') + meldCount;
  let s = cache.get(key);
  if (s === undefined) {
    if (cache.size > 200000) cache.clear();
    s = shanten(counts, meldCount);
    cache.set(key, s);
  }
  return s;
}

// 切った後の向聴数
function shantenAfter(p, tile) {
  const rest = closedTiles(p).filter((t) => t.id !== tile.id);
  return cachedShanten(tilesToCounts(rest), p.melds.length);
}

// 切った後の受け入れ枚数（向聴数が下がる牌の残り枚数の目安）
function ukeireAfter(p, tile, s) {
  const rest = closedTiles(p).filter((t) => t.id !== tile.id);
  const counts = tilesToCounts(rest);
  let ukeire = 0;
  for (let k = 0; k < 34; k++) {
    // 手牌と離れた牌を引いても向聴数は下がらないので調べない（七対子・国士を除く）
    const near = counts[k] > 0 || (k < 27 && (
      (k % 9 > 0 && counts[k - 1] > 0) || (k % 9 < 8 && counts[k + 1] > 0) ||
      (k % 9 > 1 && counts[k - 2] > 0) || (k % 9 < 7 && counts[k + 2] > 0)));
    if (!near && p.melds.length > 0) continue;
    counts[k]++;
    if (cachedShanten(counts, p.melds.length) < s) ukeire += Math.max(0, 4 - (counts[k] - 1));
    counts[k]--;
  }
  return ukeire;
}

// CPU用の乱数。対局のシードから作るので、同じシードなら同じ打ち方になる。
const rngs = new WeakMap();
function cpuRng(state) {
  let r = rngs.get(state);
  if (!r) {
    r = createRng((Number(state.seed) || 1) * 7919 + 13);
    rngs.set(state, r);
  }
  return r;
}

// 能力の入力を適当に決める。能力側に cpuParams があればそれを使う。
function abilityParams(state, seat, action, rng) {
  const def = ABILITIES[action.id];
  if (def.cpuParams) {
    const p = def.cpuParams(state, seat);
    if (!p) return null;
    return { type: 'ability', id: action.id, ...p };
  }
  const params = { type: 'ability', id: action.id };
  for (const need of action.needs) {
    let pool;
    if (need.kind === 'seat') pool = need.seats;
    else if (need.kind === 'ownTile') pool = need.tileIds;
    else if (need.kind === 'tileKind') pool = need.kinds || Array.from({ length: 34 }, (_, i) => i);
    else if (need.kind === 'choice') pool = need.choices.map((c) => c.value);
    if (!pool || pool.length === 0) return null;
    params[need.key] = pick(rng, pool);
  }
  if (def.validate && !def.validate(state, seat, params)) return null;
  return params;
}

// 能力を使うかどうか。使うなら操作を返す。
function maybeAbility(state, seat, actions, chance) {
  const rng = cpuRng(state);
  const abilities = actions.filter((a) => a.type === 'ability');
  if (abilities.length === 0) return null;
  const a = pick(rng, abilities);
  const c = ABILITIES[a.id].cpuChance ?? chance;
  if (next(rng) >= c) return null;
  return abilityParams(state, seat, a, rng);
}

export function chooseAction(state, seat) {
  const actions = legalActions(state, seat);
  if (actions.length === 0) return null;

  const win = actions.find((a) => a.type === 'tsumo' || a.type === 'ron');
  if (win) return win;

  // 受付窓（鳴き・打ち消し・リアクション・局開始時・並べ替え）
  if (state.pending) {
    const kind = state.pending.kind;
    if (kind === 'arrange') return actions[0];
    if (kind === 'counter' && next(cpuRng(state)) < 0.3) return actions.find((a) => a.type === 'counter');
    if (kind === 'reaction') {
      const use = maybeAbility(state, seat, actions, 0.6);
      if (use) return use;
    }
    if (kind === 'start') {
      const use = maybeAbility(state, seat, actions, 0.15);
      if (use) return use;
    }
    return actions.find((a) => a.type === 'pass');
  }

  // 手番：ときどき固有技を使う（1局2回しかないので控えめに）
  const use = maybeAbility(state, seat, actions, 0.12);
  if (use) return use;

  const p = state.players[seat];
  const tiles = closedTiles(p);
  const byId = (id) => tiles.find((t) => t.id === id);

  // リーチできるなら、待ちの枚数が多い切り方でリーチ
  const riichis = actions.filter((a) => a.type === 'riichi');
  if (riichis.length) {
    let best = null;
    for (const a of riichis) {
      const rest = tiles.filter((t) => t.id !== a.tileId);
      const counts = tilesToCounts(rest);
      const n = waits(counts, p.melds.length).reduce((s, k) => s + Math.max(0, 4 - counts[k]), 0);
      if (!best || n > best.n) best = { a, n };
    }
    return best.a;
  }

  const discards = actions.filter((a) => a.type === 'discard');
  if (discards.length === 1) return discards[0];

  // 向聴数が一番小さくなる切り方の中から、受け入れが広いものを選ぶ
  const scored = discards.map((a) => ({ a, t: byId(a.tileId) })).map((x) => ({ ...x, s: shantenAfter(p, x.t) }));
  const minS = Math.min(...scored.map((x) => x.s));
  let best = null;
  for (const x of scored.filter((y) => y.s === minS)) {
    const ukeire = ukeireAfter(p, x.t, minS);
    const k = kindIndex(x.t.kind);
    // 同点なら端・字牌から切り、赤は残す
    const tie = (isYaochu(k) ? 2 : 0) + (x.t.red ? -3 : 0);
    if (!best || ukeire > best.ukeire || (ukeire === best.ukeire && tie > best.tie)) {
      best = { a: x.a, ukeire, tie };
    }
  }
  return best.a;
}
