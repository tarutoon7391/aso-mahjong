// シード付き乱数（mulberry32）。状態は { s } だけなのでそのまま保存・復元できる。
// エンジン内の乱数は必ずここを通す（Math.random() は使わない）。

export function createRng(seed) {
  return { s: (Number(seed) >>> 0) || 1 };
}

// 0 以上 1 未満
export function next(rng) {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// 0 以上 n 未満の整数
export function int(rng, n) {
  return Math.floor(next(rng) * n);
}

export function pick(rng, arr) {
  return arr[int(rng, arr.length)];
}

// 配列をその場でシャッフルして返す
export function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = int(rng, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 重複なしで n 個選ぶ
export function sample(rng, arr, n) {
  return shuffle(rng, [...arr]).slice(0, n);
}
