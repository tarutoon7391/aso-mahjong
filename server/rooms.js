// 部屋の管理と対局の進行役。Socket.io は知らず、send(token, event, payload) で外に出す。
// タイマー・切断時のCPU代打ち・合法手の配信はここでやる（エンジンは純粋ロジックのまま）。
import { randomInt } from 'node:crypto';
import { createGame, legalActions, applyAction, nextRound } from './engine/game.js';
import { viewFor, eventsFor } from './engine/view.js';
import { chooseAction } from './cpu.js';
import { CHARACTERS, characterOf, describeCharacters } from './engine/abilities/index.js';

export const DEFAULT_DELAYS = {
  turn: 30000,      // 手番の持ち時間（能力の入力も含む）
  call: 8000,       // 鳴き・ロンの受付
  counter: 6000,    // 打ち消しの受付
  reaction: 8000,   // ロンされたときの能力の受付
  start: 12000,     // 局開始時の能力の受付
  arrange: 30000,   // 山の並べ替え
  cpu: 700,         // CPUが考えるふりをする時間
  roundEnd: 9000,   // 局結果を見せる時間
  emptyRoom: 5 * 60 * 1000, // 全員切断した部屋を消すまで
};

const CPU_NAMES = ['CPU・松', 'CPU・竹', 'CPU・梅'];

// 時間切れのときの既定の操作：パス > ツモ切り > 最初の打牌
function defaultAction(state, seat, actions) {
  const pass = actions.find((a) => a.type === 'pass');
  if (pass) return pass;
  const drawn = state.players[seat].drawn;
  const tsumogiri = drawn && actions.find((a) => a.type === 'discard' && a.tileId === drawn.id);
  if (tsumogiri) return tsumogiri;
  const discards = actions.filter((a) => a.type === 'discard');
  return discards[discards.length - 1] || actions[0];
}

export class Room {
  constructor(code, { send, delays = {}, onEmpty = () => {}, seed = null } = {}) {
    this.code = code;
    this.send = send;
    this.delays = { ...DEFAULT_DELAYS, ...delays };
    this.onEmpty = onEmpty;
    this.fixedSeed = seed;
    this.members = [];       // { token, name, connected, isCpu, seat }
    this.hostToken = null;
    this.status = 'lobby';   // lobby / playing / ended
    this.state = null;
    this.prompts = {};       // seat -> { id, key, timer, deadline, human }
    this.promptSeq = 0;
    this.pendingSeq = 0;
    this.lastPending = null;
    this.roundTimer = null;
    this.emptyTimer = null;
  }

  member(token) {
    return this.members.find((m) => m.token === token);
  }

  humans() {
    return this.members.filter((m) => !m.isCpu);
  }

  // ---------- 入退室 ----------

  join(token, name) {
    let m = this.member(token);
    if (m) {
      m.connected = true;
      if (name) m.name = name;
    } else {
      if (this.status !== 'lobby') throw new Error('対局中の部屋には入れません');
      if (this.humans().length >= 4) throw new Error('満員です');
      const characterId = CHARACTERS[this.members.length % CHARACTERS.length].id;
      m = { token, name: name || '名無し', connected: true, isCpu: false, seat: null, characterId };
      this.members.push(m);
      if (!this.hostToken) this.hostToken = token;
    }
    clearTimeout(this.emptyTimer);
    this.broadcastLobby();
    if (this.status !== 'lobby' && m.seat !== null) this.resync(m);
    return m;
  }

  leave(token) {
    const m = this.member(token);
    if (!m) return;
    if (this.status === 'lobby') {
      this.members = this.members.filter((x) => x !== m);
      if (this.hostToken === token) this.hostToken = this.humans()[0]?.token ?? null;
    } else {
      m.connected = false;
      this.handoverToCpu(m);
    }
    this.broadcastLobby();
    this.checkEmpty();
  }

  disconnect(token) {
    const m = this.member(token);
    if (!m) return;
    m.connected = false;
    if (this.status === 'playing') this.handoverToCpu(m);
    this.broadcastLobby();
    this.checkEmpty();
  }

  checkEmpty() {
    if (this.humans().some((m) => m.connected)) return;
    clearTimeout(this.emptyTimer);
    const wait = this.humans().length === 0 ? 0 : this.delays.emptyRoom;
    this.emptyTimer = setTimeout(() => {
      this.destroy();
      this.onEmpty(this);
    }, wait);
  }

  destroy() {
    clearTimeout(this.roundTimer);
    clearTimeout(this.emptyTimer);
    for (const seat of Object.keys(this.prompts)) this.clearPrompt(seat);
  }

  lobbyFor(m) {
    return {
      code: this.code,
      status: this.status,
      isHost: m.token === this.hostToken,
      mySeat: m.seat,
      myCharacterId: m.characterId,
      characters: describeCharacters(),
      members: this.members.map((x) => ({
        name: x.name, connected: x.connected, isCpu: x.isCpu, seat: x.seat, isHost: x.token === this.hostToken,
        characterId: x.characterId,
      })),
    };
  }

  broadcastLobby() {
    for (const m of this.humans()) if (m.connected) this.send(m.token, 'room:state', this.lobbyFor(m));
  }

  // キャラ選択（対局中は変えられない）
  configure(token, { characterId } = {}) {
    const m = this.member(token);
    if (!m || this.status === 'playing') return;
    if (!characterOf(characterId)) throw new Error('そのキャラクターはいません');
    m.characterId = characterId;
    this.broadcastLobby();
  }

  // ---------- 対局 ----------

  start(token) {
    if (token !== this.hostToken) throw new Error('開始できるのはホストだけです');
    if (this.status === 'playing') throw new Error('すでに対局中です');
    // CPUを入れ直して席を決める
    this.members = this.humans();
    let n = 0;
    while (this.members.length < 4) {
      const characterId = CHARACTERS[randomInt(CHARACTERS.length)].id;
      this.members.push({ token: `cpu-${n}`, name: CPU_NAMES[n], connected: true, isCpu: true, seat: null, characterId });
      n++;
    }
    this.members.forEach((m, i) => { m.seat = i; });
    this.status = 'playing';
    this.state = createGame(this.fixedSeed ?? randomInt(1, 2 ** 31), this.gameOptions());
    this.prompts = {};
    this.broadcastLobby();
    this.after([]);
  }

  gameOptions() {
    return { characters: [0, 1, 2, 3].map((seat) => this.bySeat(seat).characterId) };
  }

  bySeat(seat) {
    return this.members.find((m) => m.seat === seat);
  }

  names() {
    return [0, 1, 2, 3].map((s) => this.bySeat(s)?.name ?? '');
  }

  // 視点別ステート・イベント・その人への問い（合法手）を1通にまとめて送る
  sendView(m, events = []) {
    const cur = this.prompts[m.seat];
    const prompt = cur && cur.human
      ? { promptId: cur.id, actions: cur.actions, limitMs: cur.limit, remainingMs: Math.max(0, cur.deadline - Date.now()), ...this.promptExtra(m.seat) }
      : null;
    this.send(m.token, 'game:update', {
      view: { ...viewFor(this.state, m.seat), names: this.names() },
      events: eventsFor(events, m.seat),
      prompt,
    });
  }

  // 受付の種類ごとの案内文
  promptExtra() {
    const pending = this.state.pending;
    if (!pending) return {};
    switch (pending.kind) {
      case 'counter':
        return {
          text: `${this.bySeat(pending.ability.seat).name} の「${pending.ability.name}」を打ち消す？`,
          passLabel: '見送る',
          abilityId: pending.ability.params.id,
        };
      case 'reaction': return { text: 'ロンされた！ 能力を使う？', passLabel: '使わない' };
      case 'start': return { text: '局開始時の能力を使う？', passLabel: '使わない' };
      case 'arrange': return { text: '山の上の牌を並べ替える' };
      default: return {};
    }
  }

  // 再接続した人に今の状態を送り直す（CPUが代打ち中だった問いは本人に戻す）
  resync(m) {
    if (!this.state) return;
    if (this.status === 'playing' && this.prompts[m.seat]) {
      this.clearPrompt(m.seat);
      this.issuePrompts();
    }
    this.sendView(m);
  }

  // 切断した人の手番はCPUが打つ
  handoverToCpu(m) {
    if (m.seat === null || !this.prompts[m.seat]) return;
    this.clearPrompt(m.seat);
    this.issuePrompts();
  }

  // 操作を適用した後の共通処理：次の人への問いを作り、全員に今の状態を送る
  after(events) {
    const st = this.state;
    const playing = st.phase !== 'GAME_END' && st.phase !== 'ROUND_END';
    if (playing) this.issuePrompts();
    else for (const seat of Object.keys(this.prompts)) this.clearPrompt(seat);

    for (const m of this.humans()) if (m.connected) this.sendView(m, events);

    if (st.phase === 'GAME_END') {
      this.status = 'ended';
      this.broadcastLobby();
    } else if (st.phase === 'ROUND_END') {
      clearTimeout(this.roundTimer);
      this.roundTimer = setTimeout(() => {
        const { events: ev } = nextRound(st);
        this.after(ev);
      }, this.delays.roundEnd);
    }
  }

  clearPrompt(seat) {
    const cur = this.prompts[seat];
    if (cur) clearTimeout(cur.timer);
    delete this.prompts[seat];
  }

  // 受付窓ごとのキー。同じ窓の間は、他の人が答えても自分のタイマーを引き継ぐ。
  windowKey() {
    const st = this.state;
    if (st.pending !== this.lastPending) {
      this.lastPending = st.pending;
      this.pendingSeq++;
    }
    return st.pending ? `W${this.pendingSeq}` : `T${st.log.length}`;
  }

  issuePrompts() {
    const st = this.state;
    const key = this.windowKey();
    for (let seat = 0; seat < 4; seat++) {
      const actions = legalActions(st, seat);
      const cur = this.prompts[seat];
      if (actions.length === 0) {
        if (cur) this.clearPrompt(seat);
        continue;
      }
      if (cur && cur.key === key) continue;
      if (cur) this.clearPrompt(seat);

      const m = this.bySeat(seat);
      const human = !m.isCpu && m.connected;
      const limit = human ? (st.pending ? (this.delays[st.pending.kind] ?? this.delays.call) : this.delays.turn) : this.delays.cpu;
      const id = ++this.promptSeq;
      const timer = setTimeout(() => this.auto(seat, id), limit);
      this.prompts[seat] = { id, key, timer, human, actions, limit, deadline: Date.now() + limit };
    }
  }

  // 時間切れ・CPUの手番
  auto(seat, id) {
    const cur = this.prompts[seat];
    if (!cur || cur.id !== id) return;
    const st = this.state;
    const actions = legalActions(st, seat);
    if (actions.length === 0) return;
    const action = cur.human ? defaultAction(st, seat, actions) : (chooseAction(st, seat) || defaultAction(st, seat, actions));
    this.apply(seat, action);
  }

  // クライアントからの操作
  handleAction(token, { action, promptId } = {}) {
    const m = this.member(token);
    if (!m || m.seat === null || this.status !== 'playing') return;
    const cur = this.prompts[m.seat];
    if (!cur || cur.id !== promptId) return; // 古い問いへの返事・二重送信は捨てる
    try {
      this.apply(m.seat, action);
    } catch (err) {
      this.send(token, 'app:error', { message: '不正な操作です' });
      this.sendView(m);
    }
  }

  apply(seat, action) {
    const { events } = applyAction(this.state, seat, action);
    this.clearPrompt(seat);
    this.after(events);
  }
}

// 部屋の一覧
export class RoomManager {
  constructor({ send, delays } = {}) {
    this.send = send;
    this.delays = delays;
    this.rooms = new Map();      // code -> Room
    this.tokenRoom = new Map();  // token -> code
  }

  newCode() {
    for (;;) {
      const code = String(randomInt(1000, 10000));
      if (!this.rooms.has(code)) return code;
    }
  }

  roomOf(token) {
    return this.rooms.get(this.tokenRoom.get(token));
  }

  create(token, name) {
    this.leave(token);
    const room = new Room(this.newCode(), {
      send: this.send,
      delays: this.delays,
      onEmpty: (r) => this.remove(r),
    });
    this.rooms.set(room.code, room);
    this.tokenRoom.set(token, room.code);
    room.join(token, name);
    return room;
  }

  join(token, code, name) {
    const room = this.rooms.get(String(code || '').trim());
    if (!room) throw new Error('その部屋は見つかりません');
    const current = this.roomOf(token);
    if (current && current !== room) this.leave(token);
    room.join(token, name);
    this.tokenRoom.set(token, room.code);
    return room;
  }

  leave(token) {
    const room = this.roomOf(token);
    if (!room) return;
    room.leave(token);
    this.tokenRoom.delete(token);
  }

  remove(room) {
    this.rooms.delete(room.code);
    for (const [token, code] of this.tokenRoom) if (code === room.code) this.tokenRoom.delete(token);
  }
}
