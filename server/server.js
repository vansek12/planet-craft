// Сервер друзей для Planet Craft (Render / VPS): онлайн-статус, мини-профили, заявки и обмен/синхронизация сборок (без чата).
// Запуск: npm install && npm start   (порт: process.env.PORT, по умолчанию 8787)
const http = require('http');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT === '0' ? 0 : Number(process.env.PORT) || 8787;
const FILE = process.env.DATA_FILE ? path.resolve(process.env.DATA_FILE) : path.join(__dirname, 'data.json');
const GIST_ID = (process.env.GIST_ID || '').trim();
const GITHUB_TOKEN = (process.env.GITHUB_TOKEN || '').trim();
const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const UPSTASH_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const NAME_RE = /^[\w\-]{2,24}(?:#\d{4})?$/;
const LOGIN_RE = /^[a-zA-Z0-9_.\-]{3,24}$/;

let db = { schema: 2, users: {}, friends: {}, pending: {}, inbox: {}, syncs: {} };
function loadSnapshot(value) {
  if (value?.schema !== 2 || !value.users || typeof value.users !== 'object') throw new Error('Unsupported friends database');
  const next = { ...db, ...value };
  for (const field of ['users', 'friends', 'pending', 'inbox', 'syncs']) {
    if (!next[field] || typeof next[field] !== 'object' || Array.isArray(next[field])) throw new Error('Invalid database field ' + field);
    next[field] = Object.assign(Object.create(null), next[field]);
  }
  db = next;
}
try {
  loadSnapshot(JSON.parse(fs.readFileSync(FILE, 'utf8')));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  loadSnapshot(db);
}
async function requestRemote(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response;
}

// Compare the previous bytes atomically so an older instance cannot overwrite a
// newer login during a rolling deploy. The digest is a version marker only.
const revision = payload => crypto.createHash('sha1').update(payload).digest('hex');
let remoteRevision;
const saveSnapshot = [
  "local old = redis.call('GET', KEYS[1])",
  "if not old then return -1 end",
  "if redis.sha1hex(old) ~= ARGV[1] then return 0 end",
  "redis.call('SET', KEYS[1], ARGV[2])",
  "return 1",
].join('\n');

async function loadRemoteDb() {
  if (Boolean(UPSTASH_URL) !== Boolean(UPSTASH_TOKEN)) throw new Error('Incomplete storage configuration');
  if (process.env.RENDER === 'true' && !remoteConfigured) throw new Error('Persistent database required');
  if (UPSTASH_URL && UPSTASH_TOKEN) {
    const r = await requestRemote(`${UPSTASH_URL}/get/planet_craft_db`, {
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    });
    const j = await r.json();
    if (j?.error || typeof j?.result !== 'string') throw new Error('Missing remote snapshot');
    loadSnapshot(JSON.parse(j.result));
    remoteRevision = revision(j.result);
  } else if (GIST_ID && GITHUB_TOKEN) {
    const r = await requestRemote(`https://api.github.com/gists/${GIST_ID}`, {
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, 'User-Agent': 'planet-craft-server' },
    });
    const j = await r.json();
    if (!j?.files) throw new Error('Invalid remote snapshot');
    const file = j.files['data.json'];
    if (file && (file.truncated || typeof file.content !== 'string')) throw new Error('Incomplete remote snapshot');
    const content = file?.content;
    if (typeof content === 'string') {
      const parsed = JSON.parse(content);
      loadSnapshot(parsed);
    }
  }
}

async function saveRemoteDb(payload) {
  try {
    if (UPSTASH_URL && UPSTASH_TOKEN) {
      const response = await requestRemote(UPSTASH_URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify(['EVAL', saveSnapshot, '1', 'planet_craft_db', remoteRevision, payload]),
      });
      const result = await response.json();
      if (result?.result !== 1) {
        console.error('Snapshot write refused: check storage and concurrent deployments');
        return false;
      }
      remoteRevision = revision(payload);
    } else if (GIST_ID && GITHUB_TOKEN) {
      await requestRemote(`https://api.github.com/gists/${GIST_ID}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          'User-Agent': 'planet-craft-server',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files: { 'data.json': { content: payload } } }),
      });
    }
    return true;
  } catch (e) { console.error('Remote DB save error:', e.name); return false; }
}

let saveTimer = null;
const remoteConfigured = !!((UPSTASH_URL && UPSTASH_TOKEN) || (GIST_ID && GITHUB_TOKEN));
let writes = Promise.resolve();
const pendingLogins = new Set();
async function saveLocal(payload) {
  const tmp = FILE + '.' + crypto.randomUUID() + '.tmp';
  try {
    await fs.promises.writeFile(tmp, payload, { flag: 'wx', mode: 0o600 });
    await fs.promises.rename(tmp, FILE);
    return true;
  } catch (error) {
    await fs.promises.unlink(tmp).catch(() => {});
    console.error('Local DB save error:', error.code);
    return false;
  }
}
// Serialize snapshots so a delayed background write cannot undo a new login.
function flush(login, candidate) {
  clearTimeout(saveTimer);
  saveTimer = null;
  writes = writes.then(async () => {
    const snapshot = login ? { ...db, users: { ...db.users, [login]: candidate } } : db;
    const payload = JSON.stringify(snapshot);
    if (remoteConfigured && !await saveRemoteDb(payload)) return false;
    const local = await saveLocal(payload);
    if (!remoteConfigured && !local) return false;
    if (login) db.users[login] = candidate;
    return true;
  }).catch(() => false);
  return writes;
}
const save = () => {
  // Coalesce bursts without starving disk writes during continuous activity.
  if (!saveTimer) saveTimer = setTimeout(flush, 400);
};

const cleanAvatar = (v) => {
  if (typeof v !== 'string') return '';
  if (/^https?:\/\//i.test(v)) return v.slice(0, 256);
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(v)) return v.slice(0, 16384);
  return '';
};
const key = (n) => String(n || '').trim().toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPass = (pw) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return `${salt}:${hash}`;
};
const verifyPass = (pw, stored) => {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, orig] = stored.split(':');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  try { return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(orig, 'hex')); } catch { return false; }
};
const online = new Map(); // key -> { ws, name, playing }

const list = (o, k) => (o[k] ||= []);
const areFriends = (a, b) => list(db.friends, a).includes(b);
const addUniqueFriend = (a, b) => {
  if (!a || !b || a === b) return;
  if (!list(db.friends, a).includes(b)) list(db.friends, a).push(b);
  if (!list(db.friends, b).includes(a)) list(db.friends, b).push(a);
};

function stateFor(k) {
  const seen = new Set();
  const uniqueFriends = [];
  for (const f of list(db.friends, k)) {
    const fk = key(f);
    if (!fk || fk === k || seen.has(fk)) continue;
    seen.add(fk);
    uniqueFriends.push(fk);
  }
  return {
    t: 'state',
    onlineCount: online.size,
    friends: uniqueFriends.map((f) => {
      const u = db.users[f] || {};
      const on = online.get(f);
      return {
        name: u.name || f,
        login: u.login || u.name || f,
        nick: u.nick || (u.name || f).split('#')[0],
        online: Boolean(on),
        playing: on?.sharePlaying === false ? null : on?.playing || null,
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

const live = require('./live-packs')({
  directory: process.env.LIVE_PACKS_DIR || path.join(path.dirname(FILE), 'live-packs'),
  authenticate(header) {
    if (typeof header !== 'string') return null;
    const match = /^Bearer ([\w.-]{3,24}):([a-f0-9]{48})$/.exec(header);
    if (!match) return null;
    const user = key(match[1]);
    return db.users[user]?.h === sha(match[2]) ? user : null;
  },
  deliver(user, message) {
    const client = online.get(user);
    if (client?.ws.readyState === 1) client.ws.send(JSON.stringify(message));
  },
});

const server = http.createServer({ requestTimeout: 900_000 }, (req, res) => {
  const snapshot = /^\/live-packs\/([a-f0-9]{32})\/snapshot$/.exec(req.url);
  if (snapshot) {
    live.http(req, res, snapshot[1]).catch(error => {
      console.error('Live pack transfer:', error.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    return;
  }
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ready: true, persistent: Boolean(remoteRevision) }));
  }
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

  let authenticating = false;
  async function commitLogin(k, user) {
    authenticating = true;
    pendingLogins.add(k);
    try {
      const ok = await flush(k, user);
      if (ws.readyState !== 1) return false;
      if (!ok) err('Не удалось сохранить сессию. Попробуйте позже.');
      return ok;
    } finally {
      pendingLogins.delete(k);
      authenticating = false;
    }
  }

  ws.on('message', async (raw) => {
    if (authenticating) return;
    const now = Date.now();
    stamps = stamps.filter((x) => now - x < 10000);
    if (stamps.push(now) > 40) return err('Слишком много запросов');
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (me && ['login', 'register', 'auth_token'].includes(m.t)) return err('Already signed in');

    const finishAuth = (k, displayName, m) => {
      const prev = online.get(k);
      if (prev && prev.ws !== ws) prev.ws.close();
      me = k;
      online.set(k, { ws, name: displayName, playing: null, sharePlaying: m.sharePlaying !== false });
      push(k);
      pushFriendsOf(k);
      broadcastStats();
    };

    if (['login', 'register', 'auth_token'].includes(m.t) && typeof m.login === 'string'
        && pendingLogins.has(key(m.login.trim().replace(/^@+/, '')))) {
      if (m.t === 'auth_token') return ws.close(1013, 'Retry later');
      return err('Вход уже выполняется. Повторите попытку позже.');
    }
    if (m.t === 'register') {
      const login = typeof m.login === 'string' ? m.login.trim().replace(/^@+/, '') : '';
      const pw = typeof m.password === 'string' ? m.password : '';
      if (!LOGIN_RE.test(login)) return err('Логин: 3–24 символа (латиница, цифры, _ . -)');
      if (pw.length < 4 || pw.length > 64) return err('Пароль должен быть от 4 до 64 символов');
      const k = key(login);
      if (db.users[k] && (db.users[k].pwHash || db.users[k].h)) {
        return err('Этот логин уже занят');
      }
      const token = crypto.randomBytes(24).toString('hex');
      const nick = typeof m.nick === 'string' && m.nick.trim() ? m.nick.trim().slice(0, 24) : login;
      const avatar = typeof m.avatar === 'string' ? cleanAvatar(m.avatar) : '';
      const accountType = m.accountType === 'elyby' ? 'elyby' : 'offline';
      const bio = typeof m.bio === 'string' ? m.bio.slice(0, 160) : '';
      const user = {
        name: login,
        login,
        nick,
        pwHash: hashPass(pw),
        h: sha(token),
        avatar,
        accountType,
        bio,
        lastSeen: now,
      };
      if (!await commitLogin(k, user)) return;
      ws.send(JSON.stringify({ t: 'auth_ok', login, token }));
      finishAuth(k, login, m);
      return;
    }

    if (m.t === 'login') {
      const login = typeof m.login === 'string' ? m.login.trim().replace(/^@+/, '') : '';
      const pw = typeof m.password === 'string' ? m.password : '';
      const k = key(login);
      const u = { ...db.users[k] };
      if (!u.pwHash || !verifyPass(pw, u.pwHash)) {
        return err('Неверный логин или пароль');
      }
      const token = crypto.randomBytes(24).toString('hex');
      u.h = sha(token);
      if (typeof m.nick === 'string' && m.nick.trim()) u.nick = m.nick.trim().slice(0, 24);
      if (typeof m.avatar === 'string') u.avatar = cleanAvatar(m.avatar) || (m.avatar === '' ? '' : u.avatar);
      if (m.accountType === 'elyby' || m.accountType === 'offline') u.accountType = m.accountType;
      u.lastSeen = now;
      if (!await commitLogin(k, u)) return;
      ws.send(JSON.stringify({ t: 'auth_ok', login: u.login || u.name, token }));
      finishAuth(k, u.login || u.name, m);
      return;
    }

    if (m.t === 'auth_token') {
      const login = typeof m.login === 'string' ? m.login.trim().replace(/^@+/, '') : '';
      const token = typeof m.token === 'string' ? m.token : '';
      const k = key(login);
      let u = db.users[k];
      if (!LOGIN_RE.test(login) || token.length < 16) {
        ws.send(JSON.stringify({ t: 'auth_expired', msg: 'Сессия аккаунта истекла, войдите снова' }));
        return;
      }
      if (!u && !remoteRevision && !Object.keys(db.users).length) {
        ws.send(JSON.stringify({ t: 'auth_unavailable' }));
        return;
      }
      if (!u?.h || u.h !== sha(token)) {
        ws.send(JSON.stringify({ t: 'auth_expired', msg: 'Сессия аккаунта истекла, войдите снова' }));
        return;
      }
      if (typeof m.nick === 'string' && m.nick.trim()) u.nick = m.nick.trim().slice(0, 24);
      if (typeof m.avatar === 'string') u.avatar = cleanAvatar(m.avatar) || (m.avatar === '' ? '' : u.avatar);
      if (m.accountType === 'elyby' || m.accountType === 'offline') u.accountType = m.accountType;
      if (typeof m.bio === 'string') u.bio = m.bio.slice(0, 160);
      u.lastSeen = now;
      save();
      finishAuth(k, u.login || u.name, m);
      return;
    }

    if (!me || online.get(me)?.ws !== ws) return err('Сначала войдите');
    if (typeof m.t === 'string' && m.t.startsWith('live_')) {
      if (typeof m.request !== 'string' || m.request.length > 64) return;
      try {
        ws.send(JSON.stringify({ t: 'live_response', request: m.request, pack: live.command(me, m) }));
      } catch (error) {
        ws.send(JSON.stringify({ t: 'live_response', request: m.request, error: error.message }));
      }
      return;
    }
    const self = online.get(me);

    if (m.t === 'presence') {
      if (typeof m.sharePlaying === 'boolean') self.sharePlaying = m.sharePlaying;
      self.playing = self.sharePlaying && typeof m.playing === 'string' ? m.playing.slice(0, 64) : null;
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
        // A cached contact is not proof of consent. Only repair a missing
        // reciprocal entry if the other side is already stored by the server.
        if (db.users[fk] && areFriends(fk, me) && !areFriends(me, fk)) {
          list(db.friends, me).push(fk);
          changed = true;
        }
      }
      if (changed) save();
      push(me);
    } else if (m.t === 'add') {
      const rawTo = typeof m.to === 'string' ? m.to.trim().replace(/^@+/, '') : '';
      const to = key(rawTo);
      if (to === me) return err('Нельзя добавить самого себя');
      if (!db.users[to]) {
        return err('Игрок не найден (проверьте логин или тег Nick#1234)');
      }
      if (areFriends(me, to)) return err('Вы уже друзья');
      if (list(db.pending, me).includes(to)) {
        db.pending[me] = db.pending[me].filter((x) => x !== to);
        addUniqueFriend(me, to);
      } else if (!list(db.pending, to).includes(me)) {
        list(db.pending, to).push(me);
      }
      save(); push(me); push(to);
    } else if (m.t === 'accept' || m.t === 'decline') {
      const from = typeof m.from === 'string' ? key(m.from) : '';
      if (!list(db.pending, me).includes(from)) return;
      db.pending[me] = db.pending[me].filter((x) => x !== from);
      if (m.t === 'accept') { addUniqueFriend(me, from); }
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
}, 30000).unref();

// Never start writing a stale local copy over a configured store we could not read.
loadRemoteDb().then(() => server.listen(PORT, process.env.HOST || undefined, () => {
  console.log(`Сервер друзей запущен на порту ${server.address().port}`);
})).catch(() => {
  console.error('Remote database unavailable or invalid. Server startup stopped to protect saved data.');
  process.exitCode = 1;
});
