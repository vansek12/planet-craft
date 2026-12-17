const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const MAX_BYTES = 1025 * 1024 * 1024;
const ID = /^[a-f0-9]{32}$/;
const INVITE = /^[a-f0-9]{48}$/;

module.exports = function livePacks({ directory, authenticate, deliver }) {
  const activeUploads = new Set();
  const packPath = (id) => path.join(directory, id);
  const read = (id) => {
    if (typeof id !== 'string' || !ID.test(id)) return null;
    try {
      return JSON.parse(fs.readFileSync(path.join(packPath(id), 'pack.json'), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  };
  const write = (pack) => {
    const file = path.join(packPath(pack.id), 'pack.json');
    fs.writeFileSync(file + '.tmp', JSON.stringify(pack));
    fs.renameSync(file + '.tmp', file);
  };
  const role = (pack, user) => pack.owner === user ? 'owner' : (
    pack.members.find(member => member.login === user)?.role
  );
  const view = (pack, user) => ({
    id: pack.id, name: pack.name, version: pack.version, loader: pack.loader,
    revision: pack.revision, role: role(pack, user), owner: pack.owner,
    ...(pack.owner === user ? { invite: pack.invite, members: pack.members } : {}),
  });
  const broadcast = (pack) => {
    for (const user of [pack.owner, ...pack.members.map(member => member.login)]) {
      deliver(user, { t: 'live_changed', pack: view(pack, user) });
    }
  };

  function command(user, m) {
    if (m.t === 'live_create') {
      if (typeof m.name !== 'string' || !/^[\w.-]{1,32}$/.test(m.version || '') ||
          !['vanilla', 'fabric', 'forge', 'quilt', 'neoforge', 'forgeoptifine', 'optifine'].includes(m.loader)) {
        throw new Error('Invalid pack settings');
      }
      const pack = {
        id: crypto.randomBytes(16).toString('hex'), invite: crypto.randomBytes(24).toString('hex'),
        owner: user, members: [], revision: 0,
        name: m.name.trim().slice(0, 48) || 'Minecraft', version: m.version, loader: m.loader,
      };
      fs.mkdirSync(packPath(pack.id), { recursive: true, mode: 0o700 });
      write(pack);
      return view(pack, user);
    }
    const pack = read(m.id);
    if (!pack) throw new Error('Shared pack not found');
    if (m.t === 'live_join') {
      if (typeof m.invite !== 'string' || !INVITE.test(m.invite) ||
          !crypto.timingSafeEqual(Buffer.from(m.invite), Buffer.from(pack.invite)) || !pack.revision) {
        throw new Error('Invalid share code');
      }
      if (!role(pack, user)) {
        if (pack.members.length >= 100) throw new Error('Shared pack is full');
        pack.members.push({ login: user, role: 'viewer' });
        write(pack);
        broadcast(pack);
      }
    } else if (m.t === 'live_role') {
      if (pack.owner !== user) throw new Error('Only the owner can change roles');
      const member = pack.members.find(entry => entry.login === m.login);
      if (!member || !['viewer', 'editor'].includes(m.role)) throw new Error('Invalid pack role');
      member.role = m.role;
      write(pack);
      broadcast(pack);
    } else if (m.t !== 'live_status') {
      throw new Error('Unknown share command');
    }
    if (!role(pack, user)) throw new Error('Shared pack access denied');
    return view(pack, user);
  }

  async function http(req, res, id) {
    const fail = (status) => { res.writeHead(status); res.end(); };
    const user = authenticate(req.headers.authorization);
    const pack = read(id);
    if (!user || !pack || !role(pack, user)) { fail(403); return; }
    if (req.method === 'GET') {
      const revision = Number(req.headers['x-pack-revision']);
      if (!revision || revision !== pack.revision) { fail(409); return; }
      const file = path.join(packPath(id), `snapshot-${revision}.zip`);
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': fs.statSync(file).size });
      stream.pipe(res);
      res.on('close', () => stream.destroy());
      return;
    }
    if (req.method !== 'PUT') { fail(405); return; }
    if (!['owner', 'editor'].includes(role(pack, user))) { fail(403); return; }
    if (Number(req.headers['x-pack-revision']) !== pack.revision || activeUploads.has(id)) { fail(409); return; }
    const length = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(length) || length < 22 || length > MAX_BYTES) { fail(413); return; }
    const temporary = path.join(packPath(id), 'incoming.zip');
    activeUploads.add(id);
    try {
      let received = 0;
      const limit = new Transform({
        transform(chunk, _encoding, done) {
          received += chunk.length;
          done(received > length ? new Error('Invalid upload length') : null, chunk);
        },
      });
      await pipeline(req, limit, fs.createWriteStream(temporary, { mode: 0o600 }));
      const current = read(id);
      if (!['owner', 'editor'].includes(role(current, user)) ||
          authenticate(req.headers.authorization) !== user) { fail(403); return; }
      if (received !== length) { fail(400); return; }
      const previous = current.revision;
      current.revision++;
      fs.renameSync(temporary, path.join(packPath(id), `snapshot-${current.revision}.zip`));
      write(current);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(view(current, user)));
      broadcast(current);
      if (previous) fs.rm(path.join(packPath(id), `snapshot-${previous}.zip`), { force: true }, () => {});
    } finally {
      activeUploads.delete(id);
      fs.rmSync(temporary, { force: true });
    }
  }

  return { command, http };
};
