// 万能牌の展開。役判定の中では万能牌を扱わず、判定の前に「全ての化け方」を並べて一番高いものを採る。
import { kindIndex } from './tiles.js';

// tiles の中の万能牌（fixed に入っている牌は除く）を全種類に置き換えた候補を返す。
// 戻り値: [{ kinds: 種類番号の配列（tiles と同じ並び）, wildKinds: 万能牌が化けた種類 }]
export function expandWild(tiles, fixed = null) {
  const base = tiles.map((t) => kindIndex(t.kind));
  const slots = [];
  tiles.forEach((t, i) => {
    if (t.wild && t !== fixed) slots.push(i);
  });
  if (slots.length === 0) return [{ kinds: base, wildKinds: [] }];

  const out = [];
  const rec = (n, from, kinds, wildKinds) => {
    if (n === slots.length) {
      out.push({ kinds: kinds.slice(), wildKinds: wildKinds.slice() });
      return;
    }
    // 万能牌同士は入れ替えても同じなので、昇順の組み合わせだけ作る
    for (let k = from; k < 34; k++) {
      kinds[slots[n]] = k;
      wildKinds.push(k);
      rec(n + 1, k, kinds, wildKinds);
      wildKinds.pop();
    }
  };
  rec(0, 0, base.slice(), []);
  return out;
}

export const hasWild = (tiles) => tiles.some((t) => t.wild);
