// サーバーとの接続とセッション。トークンを覚えておくと、再接続で同じ席に戻れる。
const socket = io();

function loadToken() {
  try { return localStorage.getItem('aso-mahjong-token'); } catch { return null; }
}
function saveToken(token) {
  try { localStorage.setItem('aso-mahjong-token', token); } catch { /* 保存できなくても遊べる */ }
}

let token = loadToken();
socket.on('connect', () => socket.emit('session', { token }));
socket.on('session', (s) => { token = s.token; saveToken(token); });

export { socket };
