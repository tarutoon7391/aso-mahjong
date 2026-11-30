// 向聴数と待ち牌。-1 が和了、0 がテンパイ。
import { isYaochu } from './tiles.js';
import { isAgari } from './agari.js';

function regularShanten(counts, meldCount) {
  const c = counts.slice();
  const need = 4 - meldCount;
  let best = need * 2;
  const total = c.reduce((s, n) => s + n, 0);

  // rem は「まだ見ていない牌の枚数」。これ以上良くなりえない枝を切るのに使う。
  const rec = (start, mentsu, taatsu, pair, rem) => {
    if (best === -1) return;
    // 残りの牌が全部うまく面子・塔子になったとしても best を下回れないなら打ち切り
    const maxM = Math.min(need, mentsu + Math.floor(rem / 3));
    const maxT = Math.min(need - maxM, taatsu + Math.floor((rem - 3 * (maxM - mentsu)) / 2));
    if ((need - maxM) * 2 - maxT - 1 >= best) return;

    let i = start;
    while (i < 34 && c[i] === 0) i++;
    if (i >= 34) {
      const t = Math.min(taatsu, need - mentsu);
      const s = (need - mentsu) * 2 - t - pair;
      if (s < best) best = s;
      return;
    }

    const suited = i < 27;
    const n = i % 9;
    if (c[i] >= 3) {
      c[i] -= 3; rec(i, mentsu + 1, taatsu, pair, rem - 3); c[i] += 3;
    }
    if (suited && n <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      rec(i, mentsu + 1, taatsu, pair, rem - 3);
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
    // 面子＋塔子が必要数に達していたら、これ以上塔子を取っても向聴数は変わらない
    const room = mentsu + taatsu < need;
    if (c[i] >= 2) {
      c[i] -= 2;
      if (!pair) rec(i, mentsu, taatsu, 1, rem - 2);
      if (room) rec(i, mentsu, taatsu + 1, pair, rem - 2);
      c[i] += 2;
    }
    if (room && suited && n <= 7 && c[i + 1] > 0) {
      c[i]--; c[i + 1]--;
      rec(i, mentsu, taatsu + 1, pair, rem - 2);
      c[i]++; c[i + 1]++;
    }
    if (room && suited && n <= 6 && c[i + 2] > 0) {
      c[i]--; c[i + 2]--;
      rec(i, mentsu, taatsu + 1, pair, rem - 2);
      c[i]++; c[i + 2]++;
    }
    // 孤立牌として捨てる
    const keep = c[i];
    c[i] = 0;
    rec(i + 1, mentsu, taatsu, pair, rem - keep);
    c[i] = keep;
  };

  rec(0, 0, 0, 0, total);
  return best;
}

function chiitoiShanten(counts) {
  let pairs = 0;
  let kinds = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] > 0) kinds++;
    if (counts[i] >= 2) pairs++;
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

function kokushiShanten(counts) {
  let kinds = 0;
  let pair = 0;
  for (let i = 0; i < 34; i++) {
    if (!isYaochu(i) || counts[i] === 0) continue;
    kinds++;
    if (counts[i] >= 2) pair = 1;
  }
  return 13 - kinds - pair;
}

// 向聴数。counts は門前部分の枚数表、meldCount は副露の数。
export function shanten(counts, meldCount = 0) {
  let s = regularShanten(counts, meldCount);
  if (meldCount === 0) {
    s = Math.min(s, chiitoiShanten(counts), kokushiShanten(counts));
  }
  return s;
}

// 待ち牌の種類一覧。counts は 3n+1 枚の枚数表。
export function waits(counts, meldCount = 0) {
  const c = counts.slice();
  const result = [];
  for (let k = 0; k < 34; k++) {
    c[k]++;
    if (isAgari(c, meldCount)) result.push(k);
    c[k]--;
  }
  return result;
}
