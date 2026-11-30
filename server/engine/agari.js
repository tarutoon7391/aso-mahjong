// 和了形の判定と分解。枚数表（34種）で扱う。
// 能力で同じ牌が5枚以上になりうるので、「1種4枚まで」の前提は置かない。
import { isYaochu } from './tiles.js';

// 面子に分解する。counts は雀頭を抜いた後の枚数表。
function extractSets(counts, start, sets, out) {
  let i = start;
  while (i < 34 && counts[i] === 0) i++;
  if (i >= 34) {
    out.push(sets.slice());
    return;
  }
  // 刻子
  if (counts[i] >= 3) {
    counts[i] -= 3;
    sets.push({ type: 'ko', kind: i });
    extractSets(counts, i, sets, out);
    sets.pop();
    counts[i] += 3;
  }
  // 順子
  if (i < 27 && i % 9 <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    sets.push({ type: 'shun', kind: i });
    extractSets(counts, i, sets, out);
    sets.pop();
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
  }
}

// 門前部分（3n+2枚）を「雀頭＋面子」に分解した全パターンを返す。
// 戻り値: [{ pair: 種類, sets: [{ type: 'shun'|'ko', kind }] }]
export function decompose(counts) {
  const c = counts.slice();
  const results = [];
  for (let p = 0; p < 34; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const found = [];
    extractSets(c, 0, [], found);
    for (const sets of found) results.push({ pair: p, sets });
    c[p] += 2;
  }
  return results;
}

// 七対子（同じ牌4枚を2対子とは数えない）
export function isChiitoi(counts) {
  let pairs = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 0) continue;
    if (counts[i] !== 2) return false;
    pairs++;
  }
  return pairs === 7;
}

// 国士無双
export function isKokushi(counts) {
  let total = 0;
  let hasPair = false;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 0) {
      if (isYaochu(i)) return false;
      continue;
    }
    if (!isYaochu(i)) return false;
    if (counts[i] >= 2) hasPair = true;
    total += counts[i];
  }
  return total === 14 && hasPair;
}

// 和了形かどうか。meldCount は副露（暗槓含む）の数。
export function isAgari(counts, meldCount = 0) {
  if (meldCount === 0 && (isChiitoi(counts) || isKokushi(counts))) return true;
  return decompose(counts).length > 0;
}
