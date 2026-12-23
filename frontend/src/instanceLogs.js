// Input must be the bounded, already-redacted per-instance buffer from App.vue.
const LOG_PREFIX = /^(?:\[[^\]\r\n]*\]\s*)+/;
const LEVEL_IN_PREFIX = /(?:[\/[]|\s)(TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)(?=[\]\s:])/i;
export function levelOf(text) {
  const match = LOG_PREFIX.exec(text)?.[0].match(LEVEL_IN_PREFIX)
    || /^(?:\d{4}-\d\d-\d\d[T ]\S+\s+)?(?:\d\d:\d\d:\d\d(?:[,.]\d+)?\s+)?(TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)(?=[\s:])/i.exec(text);
  if (!match) return 'other';
  const level = match[1].toLowerCase();
  return level === 'fatal' ? 'error' : level === 'warning' ? 'warn' : level === 'trace' ? 'debug' : level;
}
export function splitLog(text) {
  if (!text) return [];
  const lines = String(text).split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  let previous = 'other';
  return lines.map((value, i) => {
    const read = levelOf(value);
    const continuation = read === 'other' && /^(?:\s+at\s|\s*\.\.\.\s+\d+\s+more|Caused by:|Suppressed:)/.test(value);
    if (!continuation) previous = read;
    return { number: i + 1, text: value, level: previous };
  });
}
export function filterLog(lines, query, level) {
  const q = String(query || '').trim().toLowerCase();
  return (!q && (!level || level === 'all')) ? lines : lines.filter(line =>
    (!level || level === 'all' || line.level === level) && (!q || line.text.toLowerCase().includes(q))
  );
}
export function visibleRange(count, scroll, height, rowHeight = 20) {
  const rows = Math.max(1, Math.ceil(height / rowHeight));
  const top = Math.min(Math.max(0, count - rows), Math.max(0, Math.floor(scroll / rowHeight)));
  return [Math.max(0, top - 8), Math.min(count, top + rows + 8)];
}
