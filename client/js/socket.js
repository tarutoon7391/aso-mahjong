// サーバーとの接続。M2 で部屋・対局のイベントを足す。
const socket = io();
const status = document.getElementById('status');

socket.on('hello', ({ message }) => { status.textContent = message; });
socket.on('disconnect', () => { status.textContent = '切断されました。再接続中…'; });

export { socket };
