// Run with node --test server/server.test.js. No production config is inherited.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');

async function client(url, login) {
  const ws = new WebSocket(url);
  const queue = [];
  let waiter;
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (waiter && waiter.match(m)) waiter.resolve(m);
    else queue.push(m);
  });
  const next = match => new Promise((resolve, reject) => {
    const i = queue.findIndex(match);
    if (i !== -1) return resolve(queue.splice(i, 1)[0]);
    const timer = setTimeout(() => reject(new Error('Missing local event for ' + login)), 3000);
    waiter = { match, resolve(m) { clearTimeout(timer); waiter = null; resolve(m); } };
  });
  const send = m => ws.send(JSON.stringify(m));
  await once(ws, 'open');
  send({ t: 'register', login, password: 'local-fixture' });
  const auth = await next(m => m.t === 'auth_ok');
  await next(m => m.t === 'state');
  let seq = 0;
  async function live(t, data) {
    const request = String(++seq);
    send({ t, request, ...data });
    const m = await next(m => m.t === 'live_response' && m.request === request);
    if (m.error) throw new Error(m.error);
    return m.pack;
  }
  async function upload(id, revision) {
    const response = await fetch(url.replace('ws:', 'http:') + '/live-packs/' + id + '/snapshot', {
      method: 'PUT',
      headers: { authorization: 'Bearer ' + login + ':' + auth.token, 'x-pack-revision': String(revision) },
      body: Buffer.concat([Buffer.from([80, 75, 5, 6]), Buffer.alloc(18)]),
    });
    await response.arrayBuffer();
    return response.status;
  }
  return { next, send, live, upload, close: () => ws.terminate() };
}

test('loopback privacy, friendship, live roles, conflicts and rollback', { timeout: 20000 }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planet-server-test-'));
  const file = path.join(dir, 'data.json');
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    windowsHide: true,
    env: { PORT: '0', HOST: '127.0.0.1', DATA_FILE: file, LIVE_PACKS_DIR: path.join(dir, 'packs'),
      NODE_PATH: path.dirname(path.dirname(require.resolve('ws'))), SystemRoot: process.env.SystemRoot || '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const clients = [];
  t.after(async () => {
    clients.forEach(c => c.close());
    if (child.exitCode == null) { const exited = once(child, 'exit'); child.kill(); await exited; }
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  const [out] = await once(child.stdout, 'data');
  const url = 'ws://127.0.0.1:' + out.toString().match(/(\d+)\s*$/)[1];
  const a = await client(url, 'alpha');
  clients.push(a);
  const b = await client(url, 'bravo');
  clients.push(b);
  a.send({ t: 'restore_friends', items: [{ name: 'bravo' }] });
  const state = m => m.t === 'state';
  assert.equal((await a.next(state)).friends.length, 0);
  a.send({ t: 'add', to: 'bravo' });
  await b.next(m => state(m) && m.requests.includes('alpha'));
  b.send({ t: 'accept', from: 'alpha' });
  await b.next(m => state(m) && m.friends.length === 1);
  const friend = async () => (await b.next(state)).friends[0];
  a.send({ t: 'presence', playing: 'Visible' });
  assert.equal((await friend()).playing, 'Visible');
  a.send({ t: 'presence', sharePlaying: false, playing: 'Private' });
  const hidden = await friend();
  assert.equal(hidden.playing, null);
  assert.equal(hidden.online, true);
  a.send({ t: 'presence', playing: 'Still hidden' });
  assert.equal((await friend()).playing, null);
  a.send({ t: 'presence', sharePlaying: true, playing: 'Back' });
  assert.equal((await friend()).playing, 'Back');

  const { id, invite } = await a.live('live_create', { name: 'Test', version: '1.21.4', loader: 'fabric' });
  assert.equal(await a.upload(id, 0), 200);
  assert.equal((await b.live('live_join', { id, invite })).role, 'viewer');
  assert.equal(await b.upload(id, 1), 403);
  await a.live('live_role', { id, login: 'bravo', role: 'editor' });
  assert.deepEqual((await Promise.all([a.upload(id, 1), b.upload(id, 1)])).sort(), [200, 409]);
  await assert.rejects(b.live('live_rollback', { id, expectedRevision: 2, revision: 1 }), /LIVE_FORBIDDEN/);
  const reverted = await a.live('live_rollback', { id, expectedRevision: 2, revision: 1 });
  assert.equal(reverted.revision, 3);
  assert.equal((await b.live('live_history', { id })).history[0].rolledBackFrom, 1);
  for (let n = 0; n < 60; n++) {
    const data = await fs.readFile(file, 'utf8').catch(() => '');
    if (data && JSON.parse(data).friends.alpha?.includes('bravo')) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Friends not persisted');
});

test('unreadable remote snapshot stops startup before a stale local write', { timeout: 8000 }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planet-remote-test-'));
  const file = path.join(dir, 'data.json');
  const snapshot = JSON.stringify({ schema: 2, users: {} });
  await fs.writeFile(file, snapshot);
  const calls = [];
  const remote = require('node:http').createServer((req, res) => {
    calls.push(req.method);
    res.end(JSON.stringify({ result: 'broken-fixture' }));
  });
  remote.listen(0, '127.0.0.1');
  await once(remote, 'listening');
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    windowsHide: true,
    env: { PORT: '0', HOST: '127.0.0.1', DATA_FILE: file,
      UPSTASH_REDIS_REST_TOKEN: 'local-fixture', UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:' + remote.address().port,
      NODE_PATH: path.dirname(path.dirname(require.resolve('ws'))), SystemRoot: process.env.SystemRoot || '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode == null) child.kill();
    remote.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  let message = '';
  child.stderr.on('data', data => { message += data; });
  const [code] = await once(child, 'close');
  assert.equal(code, 1);
  assert.match(message, /startup stopped/);
  assert.doesNotMatch(message, /broken-fixture/);
  assert.deepEqual(calls, ['GET']);
  assert.equal(await fs.readFile(file, 'utf8'), snapshot);
});

test('auth survives immediate restart, rejects a rotated token and detects an empty store', { timeout: 15000 }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planet-auth-'));
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  t.after(async () => {
    await stop();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  async function start(file = 'data.json', storage = {}) {
    child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
      windowsHide: true,
      env: { ...storage, PORT: '0', HOST: '127.0.0.1', DATA_FILE: path.join(dir, file),
        LIVE_PACKS_DIR: path.join(dir, 'packs'), SystemRoot: process.env.SystemRoot || '' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const [out] = await once(child.stdout, 'data');
    return 'ws://127.0.0.1:' + out.toString().trim().split(' ').pop();
  }
  let url = await start('missing/data.json');
  async function auth(t, token) {
    const ws = new WebSocket(url);
    try {
      await once(ws, 'open');
      const reply = new Promise(resolve => ws.on('message', raw => {
        const m = JSON.parse(raw);
        if (m.t !== 'stats') resolve(m);
      }));
      ws.send(JSON.stringify({ t, login: 'tester', password: 'local-fixture', token }));
      return await reply;
    } finally { ws.terminate(); }
  }
  assert.equal((await auth('register')).t, 'error');
  await stop();
  url = await start();
  assert.equal((await auth('auth_token', 'x'.repeat(48))).t, 'auth_expired');
  assert.equal((await auth('auth_token', 'a'.repeat(48))).t, 'auth_unavailable');
  const first = await auth('register');
  assert.equal(first.t, 'auth_ok');
  await stop();
  url = await start();
  assert.equal((await auth('auth_token', first.token)).t, 'state');
  const second = await auth('login');
  assert.equal(second.t, 'auth_ok');
  await stop();
  url = await start();
  assert.equal((await auth('auth_token', first.token)).t, 'auth_expired');
  assert.equal((await auth('auth_token', second.token)).t, 'state');
  await stop();

  // Two independent Render filesystems with only Redis in common.
  let saved = JSON.stringify({ schema: 2, users: {} });
  const remote = require('node:http').createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') return res.end(JSON.stringify({ result: saved }));
    let body = '';
    for await (const chunk of req) body += chunk;
    const [cmd, script, count, key, revision, payload] = JSON.parse(body);
    assert.deepEqual([cmd, count, key], ['EVAL', '1', 'planet_craft_db']);
    assert.match(script, /redis\.sha1hex/);
    const matches = require('node:crypto').createHash('sha1').update(saved).digest('hex') === revision;
    if (matches) saved = payload;
    res.end(JSON.stringify({ result: matches ? 1 : 0 }));
  });
  remote.listen(0, '127.0.0.1');
  await once(remote, 'listening');
  t.after(() => remote.close());
  const config = { RENDER: 'true', UPSTASH_REDIS_REST_TOKEN: 'local-fixture',
    UPSTASH_REDIS_REST_URL: 'http://127.0.0.1:' + remote.address().port };
  url = await start('first.json', config);
  const created = await auth('register');
  assert.equal(created.t, 'auth_ok');
  assert.ok(JSON.parse(saved).users.tester);
  await stop();
  url = await start('fresh.json', config);
  assert.equal((await auth('auth_token', created.token)).t, 'state');
  saved = JSON.stringify({ ...JSON.parse(saved), newer: true });
  assert.equal((await auth('login')).t, 'error');
  assert.equal(JSON.parse(saved).newer, true);
});
