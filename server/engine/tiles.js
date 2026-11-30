// 牌の定義。牌は「実体（id 0〜135）」で管理し、種類（kind）は能力で書き換わりうる。
// 判定系は種類を 0〜33 の番号（kindIndex）で扱う。
//   0〜8: 萬子1〜9 / 9〜17: 筒子1〜9 / 18〜26: 索子1〜9 / 27〜30: 東南西北 / 31〜33: 白發中

const SUITS = 'mpsz';

export const KIND_COUNT = 34;

export function kindIndex(kind) {
  return SUITS.indexOf(kind[0]) * 9 + Number(kind[1]) - 1;
}

export function indexKind(i) {
  return SUITS[Math.floor(i / 9)] + ((i % 9) + 1);
}

export const isHonor = (i) => i >= 27;
export const isTerminal = (i) => i < 27 && (i % 9 === 0 || i % 9 === 8);
export const isYaochu = (i) => isHonor(i) || isTerminal(i);

// 牌の実体136個を作る。赤ドラは各色の5に1枚ずつ。
export function createTiles() {
  const tiles = [];
  for (let i = 0; i < KIND_COUNT; i++) {
    for (let c = 0; c < 4; c++) {
      const kind = indexKind(i);
      tiles.push({
        id: i * 4 + c,
        kind,
        origKind: kind,
        red: c === 0 && (i === 4 || i === 13 || i === 22),
        wild: false,
        cursedBy: null,
      });
    }
  }
  return tiles;
}

// 牌の配列 → 34種の枚数表
export function toCounts(kindIndexes) {
  const counts = new Array(KIND_COUNT).fill(0);
  for (const i of kindIndexes) counts[i]++;
  return counts;
}

export function tilesToCounts(tiles) {
  return toCounts(tiles.map((t) => kindIndex(t.kind)));
}

// 並べ替え用
export function sortTiles(tiles) {
  return tiles.sort((a, b) => kindIndex(a.kind) - kindIndex(b.kind) || a.id - b.id);
}

// "123m406p789s11z" 形式 → 種類番号の配列（0 は赤5。テスト・デバッグ用）
export function parseKinds(str) {
  const out = [];
  let digits = [];
  for (const ch of str.replace(/\s/g, '')) {
    if (ch >= '0' && ch <= '9') {
      digits.push(ch === '0' ? 5 : Number(ch));
    } else {
      const s = SUITS.indexOf(ch);
      if (s < 0) throw new Error(`牌の文字列が不正: ${str}`);
      for (const d of digits) out.push(s * 9 + d - 1);
      digits = [];
    }
  }
  if (digits.length) throw new Error(`牌の文字列が不正: ${str}`);
  return out;
}

const HONOR_NAMES = ['東', '南', '西', '北', '白', '發', '中'];
const SUIT_NAMES = ['萬', '筒', '索'];

// 表示用（例: 五萬、東）
export function kindName(i) {
  if (i >= 27) return HONOR_NAMES[i - 27];
  return '一二三四五六七八九'[i % 9] + SUIT_NAMES[Math.floor(i / 9)];
}

export function tileName(tile) {
  return (tile.red ? '赤' : '') + kindName(kindIndex(tile.kind));
}

// ドラ表示牌の種類 → ドラの種類
export function doraOf(i) {
  if (i < 27) return Math.floor(i / 9) * 9 + ((i % 9) + 1) % 9;
  if (i < 31) return 27 + ((i - 27 + 1) % 4);
  return 31 + ((i - 31 + 1) % 3);
}
