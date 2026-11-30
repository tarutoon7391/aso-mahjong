// サーバーの入口。Express で client/ を配信し、Socket.io を待ち受ける。
// ゲームのロジックは server/engine/ に置き、ここには書かない。
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { attachNet } from './net.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);

app.use(express.static(path.join(__dirname, '..', 'client')));

// Railway のヘルスチェック用
app.get('/health', (_req, res) => res.json({ ok: true }));

attachNet(io);

httpServer.listen(PORT, () => {
  console.log(`能力麻雀サーバー起動: http://localhost:${PORT}`);
});
