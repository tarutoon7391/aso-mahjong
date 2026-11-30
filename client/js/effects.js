// 演出（発声・お知らせ）
import { tileEl } from './tiles.js';

const toasts = document.getElementById('toasts');
const callouts = document.getElementById('callouts');

// 画面上部のお知らせ。tiles を渡すと牌も並べる。
export function toast(text, { tiles = null, priv = false, ms = 4500, sub = null } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (priv ? ' private' : '');
  el.style.animationDuration = `${ms}ms`;
  el.textContent = text;
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    el.append(small);
  }
  if (tiles && tiles.length) {
    const row = document.createElement('div');
    row.className = 'tiles';
    for (const t of tiles) row.append(tileEl(t, { small: true }));
    el.append(row);
  }
  toasts.append(el);
  setTimeout(() => el.remove(), ms);
  while (toasts.children.length > 4) toasts.firstChild.remove();
}

// 席の位置（0:自分 1:右 2:上 3:左）に大きく文字を出す
const POS = [[50, 78], [80, 50], [50, 22], [20, 50]];
export function callout(rel, text, cls = '') {
  const el = document.createElement('div');
  el.className = `callout ${cls}`;
  el.textContent = text;
  el.style.left = `${POS[rel][0]}%`;
  el.style.top = `${POS[rel][1]}%`;
  callouts.append(el);
  setTimeout(() => el.remove(), 1400);
}
