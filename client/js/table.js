// 卓の描画と操作。ルール判定はしない：サーバーが配った合法手（prompt.actions）の中から選んで送るだけ。
import { socket } from './socket.js';
import { tileEl, tilesRow, kindLabel, indexKind } from './tiles.js';
import { toast, callout } from './effects.js';

const $ = (id) => document.getElementById(id);
const WIND = ['東', '南', '西', '北'];
const CALL_NAME = { pon: 'ポン', chi: 'チー', minkan: 'カン', ankan: 'カン', kakan: 'カン' };

let view = null;
let prompt = null;       // { promptId, actions, limitMs }
let selected = null;     // 1回目のタップで選んだ牌
let mode = null;         // null / 'riichi' / { pick: { tileIds, resolve, reject, text } }
let resultClosedFor = null;
let characters = [];     // サーバーから届いたキャラ一覧（能力の説明つき）
let panel = null;        // 開いている能力説明パネル { seat, highlight }
let deadline = 0;        // 持ち時間の締め切り（performance.now 基準）
const auto = { nocall: false, tsumogiri: false }; // 自動操作の切り替え

export function setCharacters(list) {
  characters = list || [];
}

const abilityById = (id) => {
  for (const c of characters) for (const a of c.abilities) if (a.id === id) return a;
  return null;
};

const rel = (seat) => (seat - view.seat + 4) % 4;
const nameOf = (seat) => view.names?.[seat] || `席${seat}`;
// サーバーの文面にある「席N」を名前に置き換える
const withNames = (text) => String(text).replace(/席([0-3])/g, (_, n) => nameOf(Number(n)));

export function update({ view: v, events, prompt: p }) {
  const promptChanged = (p?.promptId ?? null) !== (prompt?.promptId ?? null);
  view = v;
  if (promptChanged) {
    cancelPick();
    prompt = p || null;
    selected = null;
    mode = null;
    startTimer(prompt);
    autoPlay();
  }
  render();
  for (const e of events || []) showEvent(e);
}

export function clearTable() {
  view = null;
  prompt = null;
  panel = null;
  $('ability-panel').classList.add('hidden');
  $('overlay').classList.add('hidden');
  closePicker();
}

// ---------- 送信 ----------

function send(action) {
  if (!prompt) return;
  socket.emit('game:action', { action, promptId: prompt.promptId });
  prompt = null;
  selected = null;
  mode = null;
  startTimer(null);
  render();
}

function startTimer(p) {
  deadline = p ? performance.now() + (p.remainingMs ?? p.limitMs) : 0;
}

// 残り秒数を0.25秒ごとに書き換える
setInterval(() => {
  const el = document.querySelector('#actions .count');
  if (!el) return;
  const sec = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  el.textContent = sec;
  el.classList.toggle('hurry', sec <= 5);
}, 250);

// 自動操作：鳴きなし（鳴きだけの受付は見送る）・ツモ切り
function autoPlay() {
  if (!prompt || !view) return;
  const types = new Set(prompt.actions.map((a) => a.type));
  const id = prompt.promptId;
  let action = null;
  if (auto.nocall && types.has('pass') && [...types].every((t) => ['pon', 'chi', 'daiminkan', 'pass'].includes(t))) {
    action = { type: 'pass' };
  } else if (auto.tsumogiri && !types.has('tsumo')) {
    const drawn = view.players[view.seat].drawn;
    const a = drawn && prompt.actions.find((x) => x.type === 'discard' && x.tileId === drawn.id);
    if (a) action = a;
  }
  if (!action) return;
  setTimeout(() => {
    if (prompt && prompt.promptId === id) send(action);
  }, action.type === 'pass' ? 150 : 600);
}

export function initTable() {
  const bind = (id, key) => {
    const b = $(id);
    b.onclick = () => {
      auto[key] = !auto[key];
      b.classList.toggle('on', auto[key]);
      autoPlay();
    };
  };
  bind('tg-nocall', 'nocall');
  bind('tg-tsumogiri', 'tsumogiri');
  $('btn-exit').onclick = () => {
    if (window.confirm('対局を抜けますか？（残りはCPUが打ちます）')) socket.emit('room:leave');
  };
}

// ---------- 演出 ----------

function showEvent(e) {
  switch (e.type) {
    case 'call': callout(rel(e.seat), CALL_NAME[e.call] || '鳴き'); break;
    case 'discard': if (e.riichi) callout(rel(e.seat), 'リーチ'); break;
    case 'ability': {
      callout(rel(e.seat), e.name, 'ability');
      const target = e.target !== undefined && e.target !== null ? ` → ${nameOf(e.target)}` : '';
      // 何が起きたか分かるように、能力の説明も一緒に出す
      toast(`${nameOf(e.seat)} が「${e.name}」を使った${target}`, { sub: abilityById(e.id)?.desc, ms: 6500 });
      break;
    }
    case 'countered':
      callout(rel(e.seat), '打ち消し', 'cancel');
      toast(`${nameOf(e.seat)} が「${e.name}」を打ち消した`);
      break;
    case 'notice': toast(withNames(e.text), { tiles: e.tiles }); break;
    case 'info': toast(withNames(e.text), { tiles: e.tiles, priv: true, ms: 8000 }); break;
    case 'roundEnd':
      if (e.result.type === 'win') for (const w of e.result.wins) callout(rel(w.seat), w.tsumo ? 'ツモ' : 'ロン');
      break;
    default: break;
  }
}

// ---------- 描画 ----------

function plate(p) {
  const el = document.createElement('div');
  el.className = 'plate' + (view.turn === p.seat && view.phase === 'TURN' ? ' turn' : '');
  el.dataset.rel = rel(p.seat);
  const nm = document.createElement('div');
  nm.className = 'nm';
  const wind = document.createElement('span');
  wind.className = 'wind';
  wind.textContent = WIND[p.wind];
  nm.append(wind, document.createTextNode(nameOf(p.seat)));
  el.append(nm);
  const badges = document.createElement('div');
  const add = (text, cls = '') => {
    const b = document.createElement('span');
    b.className = `badge ${cls}`;
    b.textContent = text;
    badges.append(b);
  };
  if (p.character) add(p.character.name, p.ultimateUsed ? 'off' : 'st');
  if (p.ki !== undefined) add(`気${p.ki}`, 'ki');
  if (p.riichi) add('リーチ');
  for (const st of p.statuses || []) add(st, 'st');
  if (badges.children.length) el.append(badges);
  // 名札をタップすると、その人の能力の説明が小さく出る
  el.onclick = () => togglePanel(p.seat);
  return el;
}

function meldsEl(melds) {
  const box = document.createElement('div');
  box.className = 'melds';
  for (const m of melds) {
    const g = document.createElement('div');
    g.className = 'meld';
    m.tiles.forEach((t, i) => {
      const hide = m.type === 'ankan' && (i === 0 || i === 3);
      g.append(tileEl(t, { small: true, back: hide }));
    });
    box.append(g);
  }
  return box;
}

// 卓：4人ぶんの層を作り、層ごと回してその人の向きにする
function ensureLayers() {
  const board = $('board');
  if (board.querySelector('.layer')) return;
  for (let r = 0; r < 4; r++) {
    const layer = document.createElement('div');
    layer.className = 'layer';
    layer.dataset.rel = r;
    layer.innerHTML = '<div class="lriver"></div><div class="lhand"><div class="backs"></div><div class="mslot"></div></div>';
    board.append(layer);
  }
}

function renderBoard() {
  ensureLayers();
  const board = $('board');
  board.querySelectorAll('.plate').forEach((el) => el.remove());
  for (const p of view.players) {
    const r = rel(p.seat);
    const layer = board.querySelector(`.layer[data-rel="${r}"]`);

    // 河（6枚ごとに折り返し。リーチ宣言牌は横向き）
    const river = layer.querySelector('.lriver');
    river.innerHTML = '';
    let row = null;
    p.river.forEach((entry, i) => {
      if (i % 6 === 0 && i < 18) {
        row = document.createElement('div');
        row.className = 'rrow';
        river.append(row);
      }
      const el = tileEl(entry.tile, { small: true });
      if (entry.riichi) el.classList.add('riichi');
      if (view.pending && view.pending.discarder === p.seat && i === p.river.length - 1) el.classList.add('last');
      row.append(el);
    });

    // リーチ棒
    layer.querySelector('.rstick')?.remove();
    if (p.riichi) {
      const stick = document.createElement('div');
      stick.className = 'rstick';
      layer.append(stick);
    }

    // 手牌（他家は伏せ牌）と副露。自分の手牌は卓の下に大きく出すので、ここには出さない。
    const backs = layer.querySelector('.backs');
    const mslot = layer.querySelector('.mslot');
    backs.innerHTML = '';
    mslot.innerHTML = '';
    if (r !== 0) {
      const n = p.handCount + (p.hasDrawn ? 1 : 0);
      for (let i = 0; i < n; i++) backs.append(tileEl(null, { tiny: true, back: true }));
      mslot.append(meldsEl(p.melds));
      board.append(plate(p));
    }
  }
}

function renderInfo() {
  const box = $('info');
  box.innerHTML = '';
  const rd = document.createElement('div');
  rd.className = 'rd';
  rd.textContent = `${WIND[view.round.wind - 27]}${view.round.number}局`;
  const rest = document.createElement('div');
  rest.className = 'rest';
  rest.textContent = `余 ${view.wallLeft}`;
  box.append(rd, rest);
  // 四辺に、それぞれの人の風と点数。親の風は赤、手番の辺は光らせる。
  for (const p of view.players) {
    const side = document.createElement('div');
    side.className = 'side' + (view.turn === p.seat && view.phase === 'TURN' ? ' turn' : '');
    side.dataset.rel = rel(p.seat);
    const inner = document.createElement('span');
    const b = document.createElement('b');
    b.textContent = WIND[p.wind];
    if (p.wind === 0) b.className = 'dealer';
    inner.append(b, document.createTextNode(p.score.toLocaleString()));
    side.append(inner);
    box.append(side);
  }

  // 左上：ドラ表示牌（5枚ぶんの枠。めくれていない分は伏せ）と本場・供託
  const dp = $('dora-panel');
  dp.innerHTML = '';
  const dora = document.createElement('div');
  dora.className = 'dora';
  for (let i = 0; i < 5; i++) {
    const t = view.doraIndicators[i];
    dora.append(t ? tileEl(t, { small: true }) : tileEl(null, { tiny: true, back: true }));
  }
  const cnt = document.createElement('div');
  cnt.className = 'cnt';
  cnt.innerHTML = '<span></span><span></span>';
  cnt.children[0].textContent = `本場 ×${view.round.honba}`;
  cnt.children[1].textContent = `供託 ×${view.round.kyotaku}`;
  dp.append(dora, cnt);

  // 場にかかっている効果
  const fx = $('fx');
  fx.innerHTML = '';
  for (const ef of view.effects || []) {
    const e = document.createElement('span');
    e.className = 'badge st';
    if (ef.type === 'mult') e.textContent = `点数${ef.value}倍`;
    else if (ef.type === 'banned') e.textContent = `禁牌：${kindLabel(indexKind(ef.kind))}`;
    else if (ef.type === 'allin') e.textContent = `オールイン：${nameOf(ef.seat)}`;
    else if (ef.type === 'extraTurn') e.textContent = `時止め：${nameOf(ef.seat)}`;
    fx.append(e);
  }
}

// ---------- 能力の説明パネル（画面の一部にだけ出す） ----------

function togglePanel(seat, highlight = null) {
  if (panel && panel.seat === seat && !highlight) panel = null;
  else panel = { seat, highlight };
  renderPanel();
}

function renderPanel() {
  const box = $('ability-panel');
  if (!panel || !view) {
    box.classList.add('hidden');
    return;
  }
  const p = view.players[panel.seat];
  const c = characters.find((x) => x.id === p.character?.id);
  if (!c) {
    panel = null;
    box.classList.add('hidden');
    return;
  }
  box.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'head';
  const title = document.createElement('b');
  title.textContent = `${nameOf(p.seat)}：${c.name}（${c.type}）`;
  head.append(title, button('閉じる', () => { panel = null; renderPanel(); }, 'sub'));
  box.append(head);
  for (const a of c.abilities) {
    const row = document.createElement('div');
    row.className = 'ab';
    if (a.kind === 'ultimate' && p.ultimateUsed) row.classList.add('used');
    if (panel.highlight === a.id) row.classList.add('hl');
    const k = document.createElement('span');
    k.className = 'k';
    k.textContent = `${a.kindLabel}${a.cost ? `・気${a.cost}` : ''}　${a.name}${a.kind === 'ultimate' && p.ultimateUsed ? '（使用済み）' : ''}`;
    const d = document.createElement('div');
    d.textContent = a.desc;
    row.append(k, d);
    box.append(row);
  }
  const common = document.createElement('div');
  common.className = 'ab';
  common.innerHTML = '<span class="k">共通・気4　打ち消し</span><div>誰かの能力宣言を無効にする</div>';
  box.append(common);
  box.classList.remove('hidden');
}

function actionsOf(type) {
  return prompt ? prompt.actions.filter((a) => a.type === type) : [];
}

function renderMe() {
  const me = view.players[view.seat];
  const bar = $('me-bar');
  bar.innerHTML = '';
  bar.append(plate(me));
  const note = document.createElement('div');
  note.className = 'note';
  const parts = [];
  if (view.waits?.length) parts.push(`待ち: ${view.waits.map((k) => kindLabel(indexKind(k))).join(' ')}${view.furiten ? '（フリテン）' : ''}`);
  if (view.peek) parts.push('次のツモ:');
  note.textContent = parts.join('　');
  if (view.peek) note.append(tileEl(view.peek, { tiny: true }));
  bar.append(note);

  // 手牌
  const hand = $('hand');
  hand.innerHTML = '';
  const discards = new Set(actionsOf('discard').map((a) => a.tileId));
  const riichis = new Set(actionsOf('riichi').map((a) => a.tileId));
  const picking = mode && mode.pick;
  const tiles = [...me.hand.map((t) => ({ t, drawn: false })), ...(me.drawn ? [{ t: me.drawn, drawn: true }] : [])];
  for (const { t, drawn } of tiles) {
    const el = tileEl(t);
    if (drawn) el.classList.add('drawn');
    let clickable = false;
    if (picking) {
      clickable = mode.pick.tileIds.includes(t.id);
      if (clickable) el.classList.add('pick');
      else el.classList.add('dim');
    } else if (mode === 'riichi') {
      clickable = riichis.has(t.id);
      if (clickable) el.classList.add('pick');
      else el.classList.add('dim');
    } else {
      clickable = discards.has(t.id);
    }
    if (clickable) el.classList.add('can');
    if (selected === t.id) el.classList.add('sel');
    el.onclick = () => onTile(t, clickable);
    hand.append(el);
  }
  const mm = $('my-melds');
  mm.innerHTML = '';
  mm.append(meldsEl(me.melds));
}

function onTile(t, clickable) {
  if (!clickable) return;
  if (mode && mode.pick) {
    const { resolve } = mode.pick;
    mode = null;
    resolve(t.id);
    render();
    return;
  }
  if (mode === 'riichi') {
    send({ type: 'riichi', tileId: t.id });
    return;
  }
  // 1回目で選択、同じ牌をもう一度で打牌
  if (selected === t.id) send({ type: 'discard', tileId: t.id });
  else {
    selected = t.id;
    render();
  }
}

function button(text, onclick, cls = '') {
  const b = document.createElement('button');
  b.textContent = text;
  b.className = cls;
  b.onclick = onclick;
  return b;
}

function chiLabel(a) {
  const me = view.players[view.seat];
  const kinds = a.tileIds.map((id) => me.hand.find((t) => t.id === id)?.kind).filter(Boolean);
  return `チー ${kinds.map((k) => k[1]).join('')}`;
}

function renderActions() {
  const box = $('actions');
  box.innerHTML = '';
  const ab = $('abilities');
  ab.innerHTML = '';
  // 自分の能力：？で説明パネル、パッシブ名は常に表示
  if ((view.myAbilities || []).length) ab.append(button('？', () => togglePanel(view.seat), 'help'));
  for (const a of view.myAbilities || []) {
    if (a.kind !== 'passive') continue;
    const s = document.createElement('span');
    s.className = 'passive';
    s.textContent = `◆${a.name}`;
    s.title = a.desc;
    s.onclick = () => togglePanel(view.seat, a.id);
    ab.append(s);
  }
  if (!prompt) return;

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));

  if (mode && mode.pick) {
    const hint = document.createElement('span');
    hint.textContent = mode.pick.text;
    box.append(count, button('やめる', () => cancelPick(), 'sub'), hint);
    return;
  }

  if (actionsOf('tsumo').length) box.append(button('ツモ', () => send({ type: 'tsumo' })));
  if (actionsOf('ron').length) box.append(button('ロン', () => send({ type: 'ron' })));
  if (actionsOf('riichi').length) {
    box.append(button('リーチ', () => {
      mode = mode === 'riichi' ? null : 'riichi';
      selected = null;
      render();
    }, mode === 'riichi' ? 'on' : ''));
  }
  for (const a of actionsOf('pon')) box.append(button('ポン', () => send(a)));
  for (const a of actionsOf('chi')) box.append(button(chiLabel(a), () => send(a)));
  for (const a of actionsOf('daiminkan')) box.append(button('カン', () => send(a)));
  for (const a of actionsOf('ankan')) box.append(button(`暗槓 ${kindLabel(indexKind(a.kind))}`, () => send(a), 'sub'));
  for (const a of actionsOf('kakan')) box.append(button('加槓', () => send(a), 'sub'));
  for (const a of actionsOf('counter')) box.append(button(`打ち消し（気${a.cost}）`, () => send({ type: 'counter' })));
  for (const a of actionsOf('arrange')) box.append(button('並べ替える', () => runArrange(a)));
  if (actionsOf('pass').length) box.append(button(prompt.passLabel || 'パス', () => send({ type: 'pass' }), 'sub'));
  box.prepend(count);
  if (prompt.text) {
    const t = document.createElement('span');
    t.textContent = prompt.text;
    box.append(t);
  }
  // 打ち消すかどうか決められるように、相手の能力の説明を出す
  const about = prompt.abilityId && abilityById(prompt.abilityId);
  if (about) {
    const d = document.createElement('div');
    d.className = 'desc';
    d.textContent = `「${about.name}」：${about.desc}`;
    box.append(d);
  }

  // 能力ボタン
  for (const a of actionsOf('ability')) {
    const label = `${a.name}${a.cost ? ` 気${a.cost}` : ''}`;
    const b = button(label, () => runAbility(a), a.react ? 'react' : (a.ult ? 'ult' : ''));
    b.title = a.desc || '';
    ab.append(b);
  }
}

// ---------- 能力の入力（対象・牌・種類などを順に聞く） ----------

function cancelPick() {
  if (mode && mode.pick) {
    const { reject } = mode.pick;
    mode = null;
    reject(new Error('cancel'));
    render();
  }
  closePicker();
}

let pickerReject = null;
function closePicker() {
  $('picker').classList.add('hidden');
  if (pickerReject) {
    const r = pickerReject;
    pickerReject = null;
    r(new Error('cancel'));
  }
}

// 選択ダイアログ。build(body, resolve) で中身を作る。
function openPicker(title, build) {
  return new Promise((resolve, reject) => {
    const body = $('picker-body');
    body.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = title;
    body.append(h);
    pickerReject = reject;
    const done = (value) => {
      pickerReject = null;
      $('picker').classList.add('hidden');
      resolve(value);
    };
    build(body, done);
    body.append(button('やめる', () => closePicker(), 'sub'));
    $('picker').classList.remove('hidden');
  });
}

function ask(need) {
  switch (need.kind) {
    case 'seat':
      return openPicker(need.text || '相手を選ぶ', (body, done) => {
        for (const s of need.seats) body.append(button(nameOf(s), () => done(s)));
      });
    case 'ownTile':
      return new Promise((resolve, reject) => {
        mode = { pick: { tileIds: need.tileIds, resolve, reject, text: need.text || '牌を選んでください' } };
        render();
      });
    case 'tileKind':
      return openPicker(need.text || '牌の種類を選ぶ', (body, done) => {
        const grid = document.createElement('div');
        grid.className = 'grid-btn';
        const kinds = need.kinds || Array.from({ length: 34 }, (_, i) => i);
        for (const k of kinds) {
          const b = button('', () => done(k));
          b.append(tileEl({ kind: indexKind(k) }, { small: true }));
          grid.append(b);
        }
        body.append(grid);
      });
    case 'choice':
      return openPicker(need.text || '選んでください', (body, done) => {
        const grid = document.createElement('div');
        grid.className = need.choices.some((c) => c.tile) ? 'grid-btn' : 'char-list';
        for (const c of need.choices) {
          const b = button(c.tile ? '' : withNames(c.label), () => done(c.value));
          if (c.tile) {
            b.append(tileEl(c.tile, { small: true }));
            if (c.label) b.title = c.label;
          }
          grid.append(b);
        }
        body.append(grid);
      });
    default:
      return Promise.reject(new Error(`未対応の入力: ${need.kind}`));
  }
}

async function runAbility(action) {
  const params = {};
  try {
    for (const need of action.needs || []) params[need.key] = await ask(need);
  } catch {
    return; // やめた
  }
  send({ type: 'ability', id: action.id, ...params });
}

// 山の並べ替え：見えている牌を、引きたい順にタップしていく
async function runArrange(action) {
  try {
    const order = await openPicker('引きたい順に牌を選ぶ（先に選んだ牌を先に引く）', (body, done) => {
      const chosen = [];
      const row = document.createElement('div');
      row.className = 'row-tiles';
      const picked = document.createElement('div');
      picked.className = 'row-tiles';
      for (const t of action.tiles) {
        const el = tileEl(t);
        el.style.cursor = 'pointer';
        el.onclick = () => {
          if (chosen.includes(t.id)) return;
          chosen.push(t.id);
          el.classList.add('dim');
          picked.append(tileEl(t, { small: true }));
          if (chosen.length === action.tiles.length) done(chosen);
        };
        row.append(el);
      }
      body.append(row, picked);
    });
    send({ type: 'arrange', order });
  } catch { /* やめた */ }
}

// ---------- 結果表示 ----------

function scoreTable(scores, deltas) {
  const table = document.createElement('table');
  table.className = 'scores';
  scores.forEach((s, seat) => {
    const tr = document.createElement('tr');
    const d = deltas ? deltas[seat] : 0;
    tr.innerHTML = '<td></td><td class="num"></td><td class="num"></td>';
    tr.children[0].textContent = nameOf(seat);
    tr.children[1].textContent = s.toLocaleString();
    tr.children[2].textContent = d ? `${d > 0 ? '+' : ''}${d.toLocaleString()}` : '';
    tr.children[2].className = `num ${d > 0 ? 'plus' : d < 0 ? 'minus' : ''}`;
    table.append(tr);
  });
  return table;
}

function renderResult() {
  const ov = $('overlay');
  const res = view.result;
  const key = res ? `${view.phase}:${view.round.number}:${view.round.honba}:${res.type}` : null;
  if (!res || resultClosedFor === key) {
    ov.classList.add('hidden');
    if (!res) resultClosedFor = null;
    return;
  }
  const body = $('overlay-body');
  body.innerHTML = '';
  const h = document.createElement('h2');

  if (res.type === 'gameEnd') {
    h.textContent = '対局終了';
    body.append(h);
    res.ranking.forEach((r, i) => {
      const row = document.createElement('div');
      row.textContent = `${i + 1}位　${nameOf(r.seat)}　${r.score.toLocaleString()}点`;
      if (i === 0) row.className = 'pts';
      body.append(row);
    });
  } else if (res.type === 'draw') {
    h.textContent = res.title || '流局';
    body.append(h);
    const t = document.createElement('div');
    t.textContent = res.tenpai ? `テンパイ：${res.tenpai.length ? res.tenpai.map(nameOf).join('、') : 'なし'}` : '';
    body.append(t);
  } else {
    h.textContent = '和了';
    body.append(h);
    for (const w of res.wins) {
      const box = document.createElement('div');
      box.className = 'win';
      const who = document.createElement('div');
      who.textContent = w.tsumo ? `${nameOf(w.seat)} のツモ` : `${nameOf(w.seat)} のロン（${nameOf(w.from)} から）`;
      const tiles = document.createElement('div');
      tiles.className = 'tiles';
      const closed = w.hand.filter((t) => t.id !== w.winTile.id);
      for (const t of closed) tiles.append(tileEl(t, { small: true }));
      const gap = document.createElement('span');
      gap.className = 'gap';
      tiles.append(gap, tileEl(w.winTile, { small: true }));
      for (const m of w.melds) {
        const g = document.createElement('span');
        g.className = 'gap';
        tiles.append(g);
        for (const t of m.tiles) tiles.append(tileEl(t, { small: true }));
      }
      const yaku = document.createElement('div');
      yaku.className = 'yaku';
      for (const [n, han] of w.yaku) {
        const y = document.createElement('span');
        y.textContent = w.yakuman ? n : `${n} ${han}翻`;
        yaku.append(y);
      }
      const pts = document.createElement('div');
      pts.className = 'pts';
      const size = w.yakuman ? w.limit : `${w.han}翻${w.fu}符${w.limit ? ` ${w.limit}` : ''}`;
      pts.textContent = `${size}　${w.points.toLocaleString()}点`;
      box.append(who, tiles, yaku, pts);
      for (const n of w.notes || []) {
        const d = document.createElement('div');
        d.className = 'muted';
        d.textContent = withNames(n);
        box.append(d);
      }
      body.append(box);
    }
    if (res.uraIndicators?.length && res.wins.some((w) => w.yaku.some(([n]) => n.includes('リーチ') || n === '裏ドラ'))) {
      const u = document.createElement('div');
      u.className = 'muted';
      u.textContent = '裏ドラ表示牌';
      body.append(u, tilesRow(res.uraIndicators, { small: true }));
    }
  }
  for (const n of res.notes || []) {
    const d = document.createElement('div');
    d.className = 'muted';
    d.textContent = withNames(n);
    body.append(d);
  }
  if (res.scores) body.append(scoreTable(res.scores, res.deltas));
  if (res.type === 'gameEnd') {
    body.append(button('部屋に戻る', () => {
      resultClosedFor = key;
      ov.classList.add('hidden');
      document.dispatchEvent(new CustomEvent('back-to-lobby'));
    }, 'primary'));
  } else {
    body.append(button('閉じる', () => {
      resultClosedFor = key;
      ov.classList.add('hidden');
    }, 'sub'));
  }
  ov.classList.remove('hidden');
}

function render() {
  if (!view) return;
  renderBoard();
  renderInfo();
  renderPanel();
  renderMe();
  renderActions();
  renderResult();
}
