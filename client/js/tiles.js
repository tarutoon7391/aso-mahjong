// 牌の表示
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
  const suit = tile.kind[0];
  const n = Number(tile.kind[1]);
  el.classList.add(suit);
  if (tile.red) el.classList.add('red');
  if (tile.wild) el.classList.add('wild');
  if (tile.cursed) el.classList.add('cursed');
  if (suit === 'z') {
    el.classList.add('honor', `z${n}`);
    el.innerHTML = `<span class="n">${tile.wild ? '万' : HONOR[n - 1]}</span>`;
  } else if (tile.wild) {
    el.classList.add('honor');
    el.innerHTML = '<span class="n">万</span>';
  } else {
    el.innerHTML = `<span class="n">${suit === 'm' ? KANJI[n - 1] : n}</span><span class="s">${SUIT[suit]}</span>`;
  }
  if (tile.id !== undefined) el.dataset.id = tile.id;
  return el;
}

export function tilesRow(tiles, opts = {}) {
  const row = document.createElement('div');
  row.className = 'row-tiles';
  for (const t of tiles) row.append(tileEl(t, opts));
  return row;
}
