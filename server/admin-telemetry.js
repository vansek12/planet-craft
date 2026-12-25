'use strict';
// Anonymous aggregate-only launcher telemetry. This module has no I/O,
// credentials, clocks other than the injected server time, or client identity.
const RETENTION_DAYS = 90;
const MAX_DAILY_STARTS = 1000;
const MAX_DAILY_VERSIONS = 64;
const MAX_VERSIONS = 128;
const DAY_MS = 86400000;
const VERSION = /^(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})(?:[-+][A-Za-z0-9][A-Za-z0-9.-]{0,31})?(?![\s\S])/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const plainObject = value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const own = (value,key) => Object.prototype.hasOwnProperty.call(value,key);
function utcDay(now) {
  if (!Number.isFinite(now)) throw new TypeError('Invalid telemetry time');
  const date = new Date(now);
  if (!Number.isFinite(date.getTime())) throw new TypeError('Invalid telemetry time');
  const day = date.toISOString().slice(0,10);
  if (!DATE.test(day)) throw new TypeError('Invalid telemetry time');
  return day;
}
function dateMs(day) {
  if (typeof day !== 'string' || !DATE.test(day)) throw new TypeError('Invalid telemetry date');
  const ms = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(ms) || utcDay(ms) !== day) throw new TypeError('Invalid telemetry date');
  return ms;
}
function checkedState(snapshot) {
  if (!plainObject(snapshot)) throw new TypeError('Invalid telemetry storage');
  if (!own(snapshot,'telemetry')) return null;
  const s = snapshot.telemetry;
  if (!plainObject(s) || Object.keys(s).length !== 3 || s.schema !== 1 || !plainObject(s.days))
    throw new TypeError('Invalid telemetry storage');
  const since = dateMs(s.since);
  const versions = new Set();
  const keys = Object.keys(s.days);
  if (keys.length > RETENTION_DAYS) throw new TypeError('Invalid telemetry retention');
  for (const [day, counts] of Object.entries(s.days)) {
    if (dateMs(day) < since || !plainObject(counts) || !Object.keys(counts).length ||
        Object.keys(counts).length > MAX_DAILY_VERSIONS) throw new TypeError('Invalid telemetry bucket');
    let total = 0;
    for (const [version,count] of Object.entries(counts)) {
      if (!VERSION.test(version) || !Number.isSafeInteger(count) || count < 1)
        throw new TypeError('Invalid telemetry count');
      total += count;
      versions.add(version);
    }
    if (!Number.isSafeInteger(total) || total > MAX_DAILY_STARTS) throw new TypeError('Invalid telemetry quota');
  }
  if (versions.size > MAX_VERSIONS) throw new TypeError('Invalid telemetry version quota');
  return s;
}
function retained(s,now) {
  const today = utcDay(now);
  const cutoff = utcDay(dateMs(today) - (RETENTION_DAYS - 1)*DAY_MS);
  const days = {};
  if (s) for (const [day,counts] of Object.entries(s.days)) {
    // Refuse to overwrite data on a backwards server clock.
    if (day > today) throw new TypeError('Telemetry clock regressed');
    if (day >= cutoff) days[day] = {...counts};
  }
  if (s && s.since > today) throw new TypeError('Telemetry clock regressed');
  return {today,cutoff,days};
}
// Called inside the durable database's private commit candidate, never on a
// live/public snapshot. False means quota reached, with no mutation.
function recordTelemetry(snapshot,payload,now=Date.now()) {
  if (!plainObject(payload) || Object.keys(payload).length !== 1 || !own(payload,'version') ||
      typeof payload.version !== 'string' || !VERSION.test(payload.version))
    throw new TypeError('Invalid launcher telemetry');
  const s = checkedState(snapshot);
  const {today,days} = retained(s,now);
  const counts = days[today] || {};
  const version = payload.version;
  const total = Object.values(counts).reduce((a,b)=>a+b,0);
  if (total >= MAX_DAILY_STARTS ||
      (!own(counts,version) && Object.keys(counts).length >= MAX_DAILY_VERSIONS)) return false;
  const versions = new Set(Object.values(days).flatMap(Object.keys));
  if (!versions.has(version) && versions.size >= MAX_VERSIONS) return false;
  days[today] = {...counts,[version]:(counts[version]||0)+1};
  snapshot.telemetry = {schema:1,since:s?.since||today,days};
  return true;
}
function telemetrySummary(snapshot,now=Date.now()) {
  const s = checkedState(snapshot);
  const {today,cutoff,days} = retained(s,now);
  const coverage = {kind:'consented-received-launcher-starts',retentionDays:RETENTION_DAYS,since:null,through:null};
  if (!s) return {launcherStarts:null,launcherVersions:null,launcherStartsByDay:null,coverage};
  coverage.since = s.since < cutoff ? cutoff : s.since;
  coverage.through = today;
  const byVersion = new Map(), byDay = [];
  let starts = 0;
  for (let t=dateMs(coverage.since),last=dateMs(today);t<=last;t+=DAY_MS) {
    const day = utcDay(t);
    const counts = days[day] || {};
    let count = 0;
    for (const [version,n] of Object.entries(counts)) {
      count += n;
      byVersion.set(version,(byVersion.get(version)||0)+n);
    }
    byDay.push({day,count});
    starts += count;
  }
  return {launcherStarts:starts,launcherVersions:[...byVersion].map(([version,count])=>({version,count}))
    .sort((a,b)=>b.count-a.count||a.version.localeCompare(b.version)),launcherStartsByDay:byDay,coverage};
}
module.exports = {recordTelemetry,telemetrySummary,RETENTION_DAYS,MAX_DAILY_STARTS,MAX_DAILY_VERSIONS,MAX_VERSIONS};
