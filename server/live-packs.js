const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const MAX_BYTES = 1025 * 1024 * 1024;
const HISTORY_LIMIT = 5;
const ID = /^[a-f0-9]{32}$/;
const INVITE = /^[a-f0-9]{48}$/;

module.exports = function livePacks({ directory, authenticate, deliver, storageStatus=()=>({writable:true}) }) {
  const writable=()=>storageStatus().writable===true;
  const requireWritable=()=>{if(!writable())throw Error('LIVE_STORAGE_UNAVAILABLE');};
  const activeUploads = new Set();
  const packPath = (id) => path.join(directory, id);
  const read = (id) => {
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('LIVE_INVALID_ID');
    let pack;
    try {
      pack=JSON.parse(fs.readFileSync(path.join(packPath(id),'pack.json'),'utf8'));
    } catch (error) {
      if(error.code==='ENOENT')return null;
      // A malformed manifest/read failure is not proof of a missing pack.
      throw new Error('LIVE_SERVER_ERROR');
    }
    if(!pack||pack.id!==id||typeof pack.owner!=='string'||!INVITE.test(pack.invite||'')||
       !Array.isArray(pack.members)||!Number.isSafeInteger(pack.revision)||pack.revision<0||
       (pack.history!=null&&!Array.isArray(pack.history)))throw new Error('LIVE_SERVER_ERROR');
    return pack;
  };
  const write = (pack) => {
    const file = path.join(packPath(pack.id), 'pack.json');
    requireWritable();
    fs.writeFileSync(file + '.tmp', JSON.stringify(pack));
    fs.renameSync(file + '.tmp', file);
  };
  const role = (pack, user) => pack.owner === user ? 'owner' : (
    pack.members.find(member => member.login === user)?.role
  );
  const view = (pack, user) => ({
    id: pack.id, name: pack.name, version: pack.version, loader: pack.loader,
    revision: pack.revision, role: role(pack, user), owner: pack.owner,
    snapshotAvailable: pack.revision>0&&fs.existsSync(path.join(packPath(pack.id),`snapshot-${pack.revision}.zip`)),
    storageWritable:writable(),
    ...(pack.owner === user ? { invite: pack.invite, members: pack.members } : {}),
  });
  const history = pack => pack.history || (pack.revision ? [{ revision: pack.revision }] : []);
  const snapshot = (pack, revision) => path.join(packPath(pack.id), `snapshot-${revision}.zip`);
  function commitSnapshot(pack, user, source, rolledBackFrom) {
    requireWritable();
    const previous = history(pack);
    const revision = pack.revision + 1;
    const target = snapshot(pack, revision);
    const bytes = fs.statSync(source).size;
    if (rolledBackFrom) {
      // A file left by an interrupted commit is newer than the committed head.
      fs.rmSync(target, { force: true });
      fs.linkSync(source, target);
    } else {
      fs.renameSync(source, target);
    }
    const entries = [{ revision, author: user, timestamp: Date.now(), bytes, rolledBackFrom }, ...previous];
    const next = { ...pack, revision, history: entries.slice(0, HISTORY_LIMIT) };
    try {
      write(next);
    } catch (error) {
      fs.rmSync(target, { force: true });
      throw error;
    }
    for (const entry of entries.slice(HISTORY_LIMIT)) {
      fs.rm(snapshot(pack, entry.revision), { force: true }, () => {});
    }
    return next;
  }
  const broadcast = (pack) => {
    for (const user of [pack.owner, ...pack.members.map(member => member.login)]) {
      deliver(user, { t: 'live_changed', pack: view(pack, user) });
    }
  };

  function command(user, m) {
    if (m.t === 'live_create') {
      requireWritable();
      if (typeof m.name !== 'string' || !/^[\w.-]{1,32}$/.test(m.version || '') ||
          !['vanilla', 'fabric', 'forge', 'quilt', 'neoforge', 'forgeoptifine', 'optifine'].includes(m.loader)) {
        throw new Error('Invalid pack settings');
      }
      const creation=typeof m.clientKey==='string'&&/^[\w-]{1,64}$/.test(m.clientKey)?m.clientKey:null;
      fs.mkdirSync(directory,{recursive:true,mode:0o700});
      // Standalone storage supports the same idempotency contract as Blob.
      // Scope the key to the authenticated owner, never to a supplied role
      // or pack ID. Serialize this synchronous create/read/write operation.
      if(creation)for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
        if(!entry.isDirectory()||!ID.test(entry.name))continue;
        const existing=read(entry.name);
        if(existing?.owner===user&&existing.creation===creation)return view(existing,user);
      }
      const pack = {
        id: crypto.randomBytes(16).toString('hex'), invite: crypto.randomBytes(24).toString('hex'),
        owner: user, members: [], revision: 0,
        ...(creation?{creation}:{}),
        name: m.name.trim().slice(0, 48) || 'Minecraft', version: m.version, loader: m.loader,
      };
      fs.mkdirSync(packPath(pack.id), { mode: 0o700 });
      write(pack);
      return view(pack, user);
    }
    const pack = read(m.id);
    if (!pack) throw new Error(writable()?'LIVE_PACK_MISSING':'LIVE_STORAGE_UNAVAILABLE');
    if (m.t === 'live_join') {
      if (typeof m.invite !== 'string' || !INVITE.test(m.invite) ||
          !crypto.timingSafeEqual(Buffer.from(m.invite), Buffer.from(pack.invite)) || !pack.revision) {
        throw new Error('Invalid share code');
      }
      if(!fs.existsSync(snapshot(pack,pack.revision)))throw new Error('LIVE_SNAPSHOT_MISSING');
      if (!role(pack, user)) {
        requireWritable();
        if (pack.members.length >= 100) throw new Error('Shared pack is full');
        pack.members.push({ login: user, role: 'viewer' });
        write(pack);
        broadcast(pack);
      }
    } else if (m.t === 'live_role') {
      if (pack.owner !== user) throw new Error('Only the owner can change roles');
      requireWritable();
      const member = pack.members.find(entry => entry.login === m.login);
      if (!member || !['viewer', 'editor'].includes(m.role)) throw new Error('Invalid pack role');
      member.role = m.role;
      write(pack);
      broadcast(pack);
    } else if (m.t === 'live_history' || m.t === 'live_rollback') {
      if (!role(pack, user)) throw new Error('LIVE_FORBIDDEN');
      if (m.t === 'live_history') return { ...view(pack, user), history: history(pack) };
      if (pack.owner !== user) throw new Error('LIVE_FORBIDDEN');
      requireWritable();
      if (activeUploads.has(pack.id) || m.expectedRevision !== pack.revision) throw new Error('LIVE_CONFLICT');
      if (!history(pack).some(entry => entry.revision === m.revision) || m.revision === pack.revision) {
        throw new Error('LIVE_SNAPSHOT_MISSING');
      }
      const file = snapshot(pack, m.revision);
      if (!fs.existsSync(file)) throw new Error('LIVE_SNAPSHOT_MISSING');
      const next = commitSnapshot(pack, user, file, m.revision);
      broadcast(next);
      return { ...view(next, user), history: next.history };
    } else if (m.t !== 'live_status') {
      throw new Error('Unknown share command');
    }
    if (!role(pack, user)) throw new Error('LIVE_FORBIDDEN');
    return view(pack, user);
  }

  async function http(req, res, id) {
    const fail = (status) => { res.writeHead(status); res.end(); };
    const user = authenticate(req.headers.authorization);
    if(!user){fail(401);return;}
    const pack = read(id);
    // The metadata protocol distinguishes a missing manifest. Snapshot HTTP
    // deliberately hides existence from unauthorized callers.
    if (!pack || !role(pack,user)) { fail(403); return; }
    if (req.method === 'GET') {
      const revision = Number(req.headers['x-pack-revision']);
      if (!revision || revision !== pack.revision) { fail(409); return; }
      const file = path.join(packPath(id), `snapshot-${revision}.zip`);
      let size;
      try { size = fs.statSync(file).size; }
      catch (error) { if (error.code !== 'ENOENT') throw error; fail(404); return; }
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': size });
      stream.pipe(res);
      res.on('close', () => stream.destroy());
      return;
    }
    if (req.method !== 'PUT') { fail(405); return; }
    if (!['owner', 'editor'].includes(role(pack, user))) { fail(403); return; }
    if (!writable()) { fail(503); return; }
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
      if(authenticate(req.headers.authorization)!==user){fail(401);return;}
      if(!current||!['owner','editor'].includes(role(current,user))){fail(403);return;}
      if(current.revision!==pack.revision){fail(409);return;}
      if(!writable()){fail(503);return;}
      if (received !== length) { fail(400); return; }
      const published = commitSnapshot(current, user, temporary);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(view(published, user)));
      broadcast(published);
    } finally {
      activeUploads.delete(id);
      fs.rmSync(temporary, { force: true });
    }
  }

  return { command, http };
};
