// ホーム画面と待機室
import { socket } from './socket.js';

const $ = (id) => document.getElementById(id);
let room = null;
let detailId = null;

function loadName() {
  try { return localStorage.getItem('aso-mahjong-name') || ''; } catch { return ''; }
}
function saveName(name) {
  try { localStorage.setItem('aso-mahjong-name', name); } catch { /* 保存できなくても遊べる */ }
}

export function initLobby() {
  $('name').value = loadName();
  $('btn-create').onclick = () => {
    saveName($('name').value);
    socket.emit('room:create', { name: $('name').value });
  };
  $('btn-join').onclick = () => {
    saveName($('name').value);
    socket.emit('room:join', { code: $('code').value, name: $('name').value });
  };
  $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
  $('btn-start').onclick = () => socket.emit('room:start');
  $('btn-leave').onclick = () => socket.emit('room:leave');
  socket.on('connect', () => { $('conn').textContent = 'サーバーに接続しました'; });
  socket.on('disconnect', () => { $('conn').textContent = '切断されました。再接続中…'; });
}

export function renderLobby(r) {
  room = r;
  if (!room) return;
  $('lobby-code').textContent = room.code;
  const ul = $('members');
  ul.innerHTML = '';
  const chars = room.characters || [];
  const charName = (id) => chars.find((c) => c.id === id)?.name;
  for (const m of room.members) {
    const li = document.createElement('li');
    const left = document.createElement('span');
    left.textContent = m.name + (m.isHost ? '（ホスト）' : '') + (m.connected ? '' : '（切断中）');
    const right = document.createElement('span');
    right.className = 'muted';
    right.textContent = m.isCpu ? 'CPU' : (charName(m.characterId) || '');
    li.append(left, right);
    ul.append(li);
  }
  for (let i = room.members.length; i < 4; i++) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = '空席（CPUが入ります）';
    ul.append(li);
  }

  // キャラ選択（サーバーがキャラ一覧を送ってくるときだけ）
  const extra = $('lobby-extra');
  extra.innerHTML = '';
  if (chars.length) {
    const h = document.createElement('h3');
    h.textContent = 'キャラクターを選ぶ';
    const list = document.createElement('div');
    list.className = 'char-list';
    const mine = room.myCharacterId;
    if (!detailId) detailId = mine || chars[0].id;
    for (const c of chars) {
      const b = document.createElement('button');
      if (c.id === mine) b.classList.add('on');
      b.innerHTML = `<b></b><span class="muted"></span>`;
      b.querySelector('b').textContent = c.name;
      b.querySelector('span').textContent = c.type;
      b.onclick = () => {
        detailId = c.id;
        socket.emit('room:config', { characterId: c.id });
        renderLobby(room);
      };
      list.append(b);
    }
    const d = chars.find((c) => c.id === detailId) || chars[0];
    const detail = document.createElement('div');
    detail.className = 'char-detail';
    for (const a of d.abilities) {
      const row = document.createElement('div');
      const k = document.createElement('span');
      k.className = 'k';
      k.textContent = `${a.kindLabel} ${a.name}：`;
      row.append(k, document.createTextNode(a.desc));
      detail.append(row);
    }
    const rule = document.createElement('div');
    rule.className = 'muted';
    rule.textContent = 'パッシブは常に発動。固有技（アクティブ・リアクション・奥義）は1局に合計2回まで選んで使える。奥義は1対局に1回。';
    extra.append(h, list, detail, rule);
  }

  const canStart = room.isHost && room.status !== 'playing';
  $('btn-start').classList.toggle('hidden', !canStart);
  $('btn-start').textContent = room.status === 'ended' ? 'もう一度対局する' : '対局を始める';
  $('lobby-wait').classList.toggle('hidden', room.isHost);
}
