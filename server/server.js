// Сервер друзей для Planet Craft (Render / VPS): онлайн-статус, мини-профили, заявки и обмен/синхронизация сборок (без чата).
// Запуск: npm install && npm start   (порт: process.env.PORT, по умолчанию 8787)
const http = require('http');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8787;
const FILE = path.join(__dirname, 'data.json');
const NAME_RE = /^[\w\-]{2,24}$/;

let db = { users: {}, friends: {}, pending: {}, inbox: {}, syncs: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* первый запуск */ }
let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFile(FILE, JSON.stringify(db), () => {}), 300);
};

const key = (n) => n.toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const online = new Map(); // key -> { ws, name, playing }

const list = (o, k) => (o[k] ||= []);
const areFriends = (a, b) => list(db.friends, a).includes(b);

function stateFor(k) {
  return {
    t: 'state',
    friends: list(db.friends, k).map((f) => {
      const u = db.users[f] || {};
      const on = online.get(f);
      return {
        name: u.name || f,
        online: Boolean(on),
        playing: on?.playing || null,
        avatar: u.avatar || '',
        accountType: u.accountType || 'offline',
        bio: u.bio || '',
        lastSeen: u.lastSeen || null,
      };
    }),
    requests: list(db.pending, k).map((r) => db.users[r]?.name || r),
    inbox: list(db.inbox, k),
    syncs: list(db.syncs ||= {}, k),
  };
}
function push(k) {
  const c = online.get(k);
  if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(stateFor(k)));
}
const pushFriendsOf = (k) => list(db.friends, k).forEach(push);

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Planet Craft Friends Server OK');
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  let me = null;
  let stamps = [];
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const err = (msg) => ws.send(JSON.stringify({ t: 'error', msg }));

  ws.on('message', (raw) => {
    const now = Date.now();
    stamps = stamps.filter((x) => now - x < 10000);
    if (stamps.push(now) > 40) return err('Слишком много запросов');
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.t === 'hello') {
      if (typeof m.name !== 'string' || !NAME_RE.test(m.name) || typeof m.token !== 'string' || m.token.length < 16) {
        return err('Неверное имя или токен');
      }
      const k = key(m.name);
      const u = db.users[k];
      if (u && u.h !== sha(m.token)) return err('Этот ник уже занят другим устройством');
      const avatar = typeof m.avatar === 'string' && /^https?:\/\//i.test(m.avatar) ? m.avatar.slice(0, 256) : (u?.avatar || '');
      const accountType = m.accountType === 'elyby' ? 'elyby' : 'offline';
      const bio = typeof m.bio === 'string' ? m.bio.slice(0, 80) : (u?.bio || '');
      db.users[k] = {
        name: m.name,
        h: u ? u.h : sha(m.token),
        avatar,
        accountType,
        bio,
        lastSeen: now,
      };
      save();
      const prev = online.get(k);
      if (prev && prev.ws !== ws) prev.ws.close();
      me = k;
      online.set(k, { ws, name: m.name, playing: null });
      push(k);
      pushFriendsOf(k);
      return;
    }
    if (!me) return err('Сначала войдите');
    const self = online.get(me);

    if (m.t === 'presence') {
      self.playing = typeof m.playing === 'string' ? m.playing.slice(0, 64) : null;
      if (db.users[me]) { db.users[me].lastSeen = now; save(); }
      pushFriendsOf(me);
    } else if (m.t === 'profile') {
      if (db.users[me]) {
        if (typeof m.bio === 'string') db.users[me].bio = m.bio.slice(0, 80);
        if (typeof m.avatar === 'string' && (!m.avatar || /^https?:\/\//i.test(m.avatar))) db.users[me].avatar = m.avatar.slice(0, 256);
        if (m.accountType === 'elyby' || m.accountType === 'offline') db.users[me].accountType = m.accountType;
        save();
        pushFriendsOf(me);
      }
    } else if (m.t === 'add') {
      const to = typeof m.to === 'string' ? key(m.to) : '';
      if (!db.users[to] || to === me) return err('Игрок не найден (он должен хотя бы раз зайти в лаунчер)');
      if (areFriends(me, to)) return err('Вы уже друзья');
      if (list(db.pending, me).includes(to)) {
        db.pending[me] = db.pending[me].filter((x) => x !== to);
        list(db.friends, me).push(to); list(db.friends, to).push(me);
      } else if (!list(db.pending, to).includes(me)) {
        list(db.pending, to).push(me);
      }
      save(); push(me); push(to);
    } else if (m.t === 'accept' || m.t === 'decline') {
      const from = typeof m.from === 'string' ? key(m.from) : '';
      if (!list(db.pending, me).includes(from)) return;
      db.pending[me] = db.pending[me].filter((x) => x !== from);
      if (m.t === 'accept') { list(db.friends, me).push(from); list(db.friends, from).push(me); }
      save(); push(me); push(from);
    } else if (m.t === 'remove') {
      const f = typeof m.name === 'string' ? key(m.name) : '';
      db.friends[me] = list(db.friends, me).filter((x) => x !== f);
      db.friends[f] = list(db.friends, f).filter((x) => x !== me);
      save(); push(me); push(f);
    } else if (m.t === 'share') {
      const to = typeof m.to === 'string' ? key(m.to) : '';
      if (!areFriends(me, to)) return err('Отправлять можно только друзьям');
      if (typeof m.code !== 'string' || m.code.length > 40000) return err('Код слишком большой');
      const box = list(db.inbox, to);
      box.push({
        id: crypto.randomUUID(),
        from: self.name,
        code: m.code,
        instName: typeof m.instName === 'string' ? m.instName.slice(0, 48) : '',
        mcVersion: typeof m.mcVersion === 'string' ? m.mcVersion.slice(0, 24) : '',
        loader: typeof m.loader === 'string' ? m.loader.slice(0, 16) : '',
        modsCount: Number.isFinite(m.modsCount) ? m.modsCount : 0,
        at: now,
      });
      if (box.length > 20) box.shift();
      save(); push(to);
    } else if (m.t === 'inbox_clear') {
      db.inbox[me] = list(db.inbox, me).filter((i) => i.id !== m.id);
      save(); push(me);
    } else if (m.t === 'sync_pack') {
      const to = typeof m.to === 'string' ? key(m.to) : '';
      if (!areFriends(me, to)) return;
      if (typeof m.sid !== 'string' || typeof m.code !== 'string' || m.code.length > 40000) return;
      const box = list(db.syncs ||= {}, to);
      const idx = box.findIndex((x) => x.sid === m.sid && key(x.from) === me);
      const entry = { id: crypto.randomUUID(), from: self.name, sid: m.sid, code: m.code, at: now };
      if (idx >= 0) box[idx] = entry; else box.push(entry);
      if (box.length > 20) box.shift();
      save(); push(to);
    } else if (m.t === 'sync_clear') {
      db.syncs ||= {};
      db.syncs[me] = list(db.syncs, me).filter((i) => i.id !== m.id);
      save();
    }
  });

  ws.on('close', () => {
    if (me && online.get(me)?.ws === ws) {
      online.delete(me);
      if (db.users[me]) { db.users[me].lastSeen = Date.now(); save(); }
      pushFriendsOf(me);
    }
  });
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false; ws.ping();
  });
}, 30000);

server.listen(PORT, () => {
  console.log(`Сервер друзей запущен на порту ${PORT}`);
});
