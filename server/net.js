// Socket.io とのつなぎ込み。ゲームのルールはここに書かない。
import { randomUUID } from 'node:crypto';
import { RoomManager } from './rooms.js';

const TOKEN_RE = /^[0-9a-f-]{36}$/;
const cleanName = (name) => String(name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) || '名無し';

export function attachNet(io, { delays } = {}) {
  const sockets = new Map(); // token -> socket
  const manager = new RoomManager({
    delays,
    send: (token, event, payload) => sockets.get(token)?.emit(event, payload),
  });

  io.on('connection', (socket) => {
    let token = null;

    const guard = (fn) => (payload) => {
      if (!token) return;
      try {
        fn(payload || {});
      } catch (err) {
        socket.emit('app:error', { message: err.message });
      }
    };

    // 最初に必ず呼ぶ。トークンで同じ席に戻れる。
    socket.on('session', (payload) => {
      const given = payload?.token;
      token = TOKEN_RE.test(given || '') ? given : randomUUID();
      const old = sockets.get(token);
      if (old && old !== socket) old.disconnect(true);
      sockets.set(token, socket);
      socket.emit('session', { token });
      const room = manager.roomOf(token);
      if (room) room.join(token);
      else socket.emit('room:state', null);
    });

    socket.on('room:create', guard(({ name }) => manager.create(token, cleanName(name))));
    socket.on('room:join', guard(({ code, name }) => manager.join(token, code, cleanName(name))));
    socket.on('room:leave', guard(() => {
      manager.leave(token);
      socket.emit('room:state', null);
    }));
    socket.on('room:start', guard((payload) => manager.roomOf(token)?.start(token, payload)));
    socket.on('room:config', guard((payload) => manager.roomOf(token)?.configure?.(token, payload)));
    socket.on('game:action', guard((payload) => manager.roomOf(token)?.handleAction(token, payload)));

    socket.on('disconnect', () => {
      if (!token || sockets.get(token) !== socket) return;
      sockets.delete(token);
      manager.roomOf(token)?.disconnect(token);
    });
  });

  return manager;
}
