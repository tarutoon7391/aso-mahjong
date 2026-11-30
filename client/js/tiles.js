// 牌の表示。図柄はSVGで描く（筒子は丸、索子は竹、萬子は漢数字＋萬）。
const KANJI = '一二三四五六七八九';
const HONOR = ['東', '南', '西', '北', '白', '發', '中'];
const SUIT = { m: '萬', p: '筒', s: '索' };
const ORDER = 'mpsz';

export const kindIndex = (kind) => ORDER.indexOf(kind[0]) * 9 + Number(kind[1]) - 1;
export const indexKind = (i) => ORDER[Math.floor(i / 9)] + ((i % 9) + 1);

export function kindLabel(kind) {
  const n = Number(kind[1]);
  return kind[0] === 'z' ? HONOR[n - 1] : KANJI[n - 1] + SUIT[kind[0]];
}

const G = '#1b7a3a';
const R = '#c3271d';
const B = '#1d4e9e';
const K = '#151515';
const SERIF = `font-family="'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP','Noto Serif CJK JP',serif" font-weight="900" text-anchor="middle"`;

// ---------- 筒子 ----------
const pin = (x, y, r, c) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="#fffdf4"/><circle cx="${x}" cy="${y}" r="${r * 0.36}" fill="${c}"/>`;

function pinzu(n, red) {
  const c = (color) => (red ? R : color);
  switch (n) {
    case 1:
      return `<circle cx="30" cy="41" r="23" fill="${B}"/><circle cx="30" cy="41" r="18" fill="#fffdf4"/><circle cx="30" cy="41" r="14" fill="${R}"/><circle cx="30" cy="41" r="8" fill="#fffdf4"/><circle cx="30" cy="41" r="4.5" fill="${G}"/>`;
    case 2: return pin(30, 22, 14, G) + pin(30, 60, 14, B);
    case 3: return pin(15, 17, 10.5, B) + pin(30, 41, 10.5, R) + pin(45, 65, 10.5, G);
    case 4: return pin(17, 22, 12, B) + pin(43, 22, 12, G) + pin(17, 60, 12, G) + pin(43, 60, 12, B);
    case 5: return pin(15, 17, 10, c(B)) + pin(45, 17, 10, c(G)) + pin(30, 41, 10, R) + pin(15, 65, 10, c(G)) + pin(45, 65, 10, c(B));
    case 6: return pin(17, 15, 10, G) + pin(43, 15, 10, G) + pin(17, 45, 10, R) + pin(43, 45, 10, R) + pin(17, 68, 10, R) + pin(43, 68, 10, R);
    case 7: return pin(13, 11, 7.8, G) + pin(30, 19, 7.8, G) + pin(47, 27, 7.8, G) + pin(18, 49, 9, R) + pin(42, 49, 9, R) + pin(18, 70, 9, R) + pin(42, 70, 9, R);
    case 8: return [11, 31, 51, 71].map((y) => pin(18, y, 8.8, B) + pin(42, y, 8.8, B)).join('');
    default: return [[15, G], [41, R], [67, B]].map(([y, col]) => [12, 30, 48].map((x) => pin(x, y, 8.6, col)).join('')).join('');
  }
}

// ---------- 索子 ----------
const stick = (x, y, h, c, rot = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-3.8" y="${-h / 2}" width="7.6" height="${h}" rx="3.4" fill="${c}"/><rect x="-3.8" y="-1.3" width="7.6" height="2.6" fill="#fffdf4"/><rect x="-3.8" y="${-h / 2 + 3}" width="7.6" height="1.4" fill="#fffdf4" opacity=".7"/><rect x="-3.8" y="${h / 2 - 4.4}" width="7.6" height="1.4" fill="#fffdf4" opacity=".7"/></g>`;

function bird() {
  return `<path d="M30 30 C14 34 12 58 30 70 C48 58 46 34 30 30Z" fill="${G}"/>
    <path d="M30 40 C22 44 22 58 30 64 C38 58 38 44 30 40Z" fill="#fffdf4"/>
    <path d="M30 46 C26 49 26 56 30 59 C34 56 34 49 30 46Z" fill="${R}"/>
    <circle cx="30" cy="20" r="9" fill="${R}"/><circle cx="33" cy="18" r="2" fill="#fffdf4"/><circle cx="33.4" cy="18" r="1" fill="${K}"/>
    <path d="M38 21 L46 23 L38 25Z" fill="#d79a1e"/>
    <path d="M24 12 L22 5 M30 10 L30 3 M36 12 L38 5" stroke="${B}" stroke-width="2" stroke-linecap="round"/>
    <path d="M22 68 L16 78 M30 71 L30 80 M38 68 L44 78" stroke="${B}" stroke-width="2.6" stroke-linecap="round"/>`;
}

function souzu(n, red) {
  const g = red ? R : G;
  const L = 30;  // 2段のときの竹の長さ
  const S = 21;  // 3段のときの竹の長さ
  switch (n) {
    case 1: return bird();
    case 2: return stick(30, 22, L, G) + stick(30, 60, L, G);
    case 3: return stick(30, 22, L, G) + stick(18, 60, L, G) + stick(42, 60, L, G);
    case 4: return stick(18, 22, L, G) + stick(42, 22, L, G) + stick(18, 60, L, G) + stick(42, 60, L, G);
    case 5: return stick(14, 22, L, g) + stick(46, 22, L, g) + stick(30, 41, L, R) + stick(14, 60, L, g) + stick(46, 60, L, g);
    case 6: return [14, 30, 46].map((x) => stick(x, 22, L, G) + stick(x, 60, L, G)).join('');
    case 7: return stick(30, 14, S, R) + [14, 30, 46].map((x) => stick(x, 41, S, G) + stick(x, 67, S, G)).join('');
    case 8:
      return stick(11, 22, L, G) + stick(23.5, 22, L, G, 24) + stick(36.5, 22, L, G, -24) + stick(49, 22, L, G)
        + stick(11, 60, L, G) + stick(23.5, 60, L, G, -24) + stick(36.5, 60, L, G, 24) + stick(49, 60, L, G);
    default:
      return [15, 41, 67].map((y) => stick(14, y, S, G) + stick(30, y, S, R) + stick(46, y, S, G)).join('');
  }
}

// ---------- 萬子・字牌 ----------
function manzu(n, red) {
  return `<text x="30" y="35" font-size="35" fill="${red ? R : K}" ${SERIF}>${KANJI[n - 1]}</text><text x="30" y="75" font-size="33" fill="${R}" ${SERIF}>萬</text>`;
}

function honor(n) {
  if (n === 5) {
    return `<rect x="9" y="10" width="42" height="62" rx="4" fill="none" stroke="${B}" stroke-width="3.2"/><rect x="14.5" y="15.5" width="31" height="51" rx="2" fill="none" stroke="${B}" stroke-width="1.2"/>`;
  }
  const color = n === 6 ? G : n === 7 ? R : K;
  return `<text x="30" y="60" font-size="52" fill="${color}" ${SERIF}>${HONOR[n - 1]}</text>`;
}

function face(tile) {
  if (tile.wild) return `<text x="30" y="40" font-size="30" fill="#7a2fb0" ${SERIF}>万</text><text x="30" y="72" font-size="30" fill="#7a2fb0" ${SERIF}>能</text>`;
  const suit = tile.kind[0];
  const n = Number(tile.kind[1]);
  if (suit === 'm') return manzu(n, tile.red);
  if (suit === 'p') return pinzu(n, tile.red);
  if (suit === 's') return souzu(n, tile.red);
  return honor(n);
}

// tile: { kind, red, wild, cursed } / opts: { small, tiny, back }
export function tileEl(tile, opts = {}) {
  const el = document.createElement('div');
  el.className = 'tile';
  if (opts.small) el.classList.add('small');
  if (opts.tiny) el.classList.add('tiny');
  if (opts.back || !tile) {
    el.classList.add('back');
    return el;
  }
  if (tile.red) el.classList.add('red');
  if (tile.wild) el.classList.add('wild');
  if (tile.cursed) el.classList.add('cursed');
  el.innerHTML = `<svg viewBox="0 0 60 82" aria-label="${kindLabel(tile.kind)}">${face(tile)}</svg>`;
  if (tile.id !== undefined) el.dataset.id = tile.id;
  return el;
}

export function tilesRow(tiles, opts = {}) {
  const row = document.createElement('div');
  row.className = 'row-tiles';
  for (const t of tiles) row.append(tileEl(t, opts));
  return row;
}
