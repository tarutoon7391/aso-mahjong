// 画面の切り替えと、サーバーからのイベントの受け口
import { socket } from './socket.js';
import { initLobby, renderLobby } from './lobby.js';
import { update, clearTable, setCharacters, initTable } from './table.js';
import { toast } from './effects.js';

const screens = ['home', 'lobby', 'table'];
function show(name) {
  for (const s of screens) document.getElementById(`screen-${s}`).classList.toggle('hidden', s !== name);
}

let room = null;
let stayOnTable = false; // 対局終了後、結果を見終わるまで卓に残す

initLobby();
initTable();

socket.on('room:state', (r) => {
  const wasPlaying = room?.status === 'playing';
  room = r;
  if (!room) {
    clearTable();
    show('home');
    return;
  }
  renderLobby(room);
  setCharacters(room.characters);
  if (room.status === 'playing') {
    stayOnTable = false;
    show('table');
  } else if (room.status === 'ended' && (wasPlaying || stayOnTable)) {
    stayOnTable = true;
    show('table');
  } else {
    clearTable();
    show('lobby');
  }
});

document.addEventListener('back-to-lobby', () => {
  stayOnTable = false;
  clearTable();
  show('lobby');
});

socket.on('game:update', (payload) => {
  if (room?.status === 'playing' || stayOnTable || payload.view.phase === 'GAME_END') {
    if (payload.view.phase === 'GAME_END') stayOnTable = true;
    show('table');
  }
  update(payload);
});

socket.on('app:error', ({ message }) => toast(message));
