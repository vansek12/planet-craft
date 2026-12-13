// Сервер друзей для Planet Craft (Render / VPS): онлайн-статус, мини-профили, заявки и обмен/синхронизация сборок (без чата).
// Запуск: npm install && npm start   (порт: process.env.PORT, по умолчанию 8787)
const http = require('http');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8787;
const FILE = path.join(__dirname, 'data.json');
const NAME_RE = /^[\w\-]{2,24}(?:#\d{4})?$/;

let db = { users: {}, friends: {}, pending: {}, inbox: {}, syncs: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* первый запуск */ }
let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFile(FILE, JSON.stringify(db), () => {}), 300);
};

const cleanAvatar = (v) => {
  if (typeof v !== 'string') return '';
  if (/^https?:\/\//i.test(v)) return v.slice(0, 256);
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(v)) return v.slice(0, 16384);
  return '';
};
const key = (n) => String(n || '').trim().toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const online = new Map(); // key -> { ws, name, playing }

const list = (o, k) => (o[k] ||= []);
const areFriends = (a, b) => list(db.friends, a).includes(b);

function stateFor(k) {
  return {
    t: 'state',
    onlineCount: online.size,
    friends: list(db.friends, k).map((f) => {
      const u = db.users[f] || {};
      const on = online.get(f);
      return {
        name: u.name || f,
        nick: u.nick || (u.name || f).split('#')[0],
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
const broadcastStats = () => {
  const msg = JSON.stringify({ t: 'stats', onlineCount: online.size });
  online.forEach((c) => { if (c.ws.readyState === 1) c.ws.send(msg); });
};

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
      if (u && u.h && u.h !== sha(m.token)) return err('Этот ник уже занят другим устройством');
      const avatar = typeof m.avatar === 'string' ? (cleanAvatar(m.avatar) || (m.avatar === '' ? '' : (u?.avatar || ''))) : (u?.avatar || '');
      const accountType = m.accountType === 'elyby' ? 'elyby' : 'offline';
      const bio = typeof m.bio === 'string' ? m.bio.slice(0, 160) : (u?.bio || '');
      const nick = typeof m.nick === 'string' && m.nick.trim() ? m.nick.trim().slice(0, 24) : m.name.split('#')[0];
      db.users[k] = {
        name: m.name,
        nick,
        h: u && u.h ? u.h : sha(m.token),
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
      broadcastStats();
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
        if (typeof m.bio === 'string') db.users[me].bio = m.bio.slice(0, 160);
        if (typeof m.avatar === 'string') db.users[me].avatar = m.avatar ? (cleanAvatar(m.avatar) || db.users[me].avatar) : '';
        if (typeof m.nick === 'string' && m.nick.trim()) db.users[me].nick = m.nick.trim().slice(0, 24);
        if (m.accountType === 'elyby' || m.accountType === 'offline') db.users[me].accountType = m.accountType;
        save();
        pushFriendsOf(me);
      }
    } else if (m.t === 'restore_friends') {
      if (!Array.isArray(m.items)) return;
      let changed = false;
      for (const item of m.items.slice(0, 50)) {
        const rawName = typeof item === 'string' ? item : item?.name;
        if (typeof rawName !== 'string' || !NAME_RE.test(rawName)) continue;
        const fk = key(rawName);
        if (fk === me) continue;
        if (!db.users[fk]) {
          db.users[fk] = {
            name: rawName,
            nick: (typeof item?.nick === 'string' && item.nick.trim() ? item.nick.trim().slice(0, 24) : rawName.split('#')[0]),
            h: null,
            avatar: cleanAvatar(item?.avatar),
            accountType: item?.accountType === 'elyby' ? 'elyby' : 'offline',
            bio: typeof item?.bio === 'string' ? item.bio.slice(0, 160) : '',
            lastSeen: Number.isFinite(item?.lastSeen) ? item.lastSeen : null,
          };
          changed = true;
        }
        if (!areFriends(me, fk)) {
          list(db.friends, me).push(fk);
          list(db.friends, fk).push(me);
          changed = true;
        }
      }
      if (changed) { save(); push(me); }
    } else if (m.t === 'add') {
      const rawTo = typeof m.to === 'string' ? m.to.trim() : '';
      const to = key(rawTo);
      if (to === me) return err('Нельзя добавить самого себя');
      if (!db.users[to]) {
        if (!rawTo.includes('#')) return err('Укажите тег игрока, например Steve#7452');
        return err('Игрок не найден (он должен хотя бы раз зайти в лаунчер)');
      }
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
      broadcastStats();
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
