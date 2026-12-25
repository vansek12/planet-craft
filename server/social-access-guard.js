'use strict';
const crypto = require('node:crypto');
const {promisify} = require('node:util');
const derive = promisify(crypto.scrypt);

// Identical on-disk format and parameters to previous versions. Only the
// asynchronous API is used: password work must not block Support, the admin
// router, WebSocket heartbeats or health checks sharing this Node process.
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password, salt, 32)).toString('hex');
}
async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(stored)) return false;
  const [salt, encoded] = stored.split(':');
  return crypto.timingSafeEqual(await derive(password, salt, 32), Buffer.from(encoded, 'hex'));
}

// All sockets share the same bounded admission state. There is deliberately no
// unbounded job queue, no reliance on forwarded-IP headers, and no disk log of
// identifiers. Monotonic time avoids wall-clock jumps. Token reconnects do
// not spend the password budget; the launcher can reconnect after sleep.
function createCredentialGate({
  clock = () => performance.now(), maxActive = 2, maxRegisters = 1,
  maxTotalPerMinute = 80, maxRegsPerMinute = 20, maxPerAccount = 7,
  periodMs = 60000, maxAccounts = 192
} = {}) {
  const all = [], registrations = [], accounts = new Map();
  let active = 0, registering = 0;
  function trim(times, now) { while (times.length && now - times[0] >= periodMs) times.shift(); }
  function begin(account, kind) {
    if (kind !== 'login' && kind !== 'register') return null;
    const reg = kind === 'register', now = clock();
    trim(all, now); trim(registrations, now);
    if (active >= maxActive || all.length >= maxTotalPerMinute ||
        (reg && (registering >= maxRegisters || registrations.length >= maxRegsPerMinute))) return null;
    for (const [k, times] of accounts) { trim(times, now); if (!times.length) accounts.delete(k); }
    const local = accounts.get(account) || [];
    if (local.length >= maxPerAccount || (!local.length && accounts.size >= maxAccounts)) return null;
    accounts.set(account, local); local.push(now); all.push(now); active++;
    if (reg) { registrations.push(now); registering++; }
    let ended = false;
    return () => { if (!ended) { active--; if (reg) registering--; ended = true; } };
  }
  return {begin};
}

// Reserve some sockets for already authenticated users; unclaimed handshakes
// have a short deadline and are removed from the pending count exactly once.
const MAX_CONNECTIONS = 256, MAX_UNSIGNED = 32, SIGN_IN_TIMEOUT_MS = 30000;
function createSocketGate({maxTotal=MAX_CONNECTIONS, maxUnsigned=MAX_UNSIGNED}={}) {
  let total=0, unsigned=0;
  return {canOpen:()=>total<maxTotal && unsigned<maxUnsigned,
    open(){
      total++;unsigned++;let signed=false,closed=false;
      return {signedIn(){if(!closed&&!signed){unsigned--;signed=true}},
        close(){if(!closed){total--;if(!signed)unsigned--;closed=true}}};
    }};
}
module.exports = {hashPassword, verifyPassword, createCredentialGate, createSocketGate, SIGN_IN_TIMEOUT_MS};
