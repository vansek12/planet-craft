import test from 'node:test';
import assert from 'node:assert/strict';
import { filterLog, splitLog, visibleRange, levelOf } from './instanceLogs.js';
import { redact } from './preferences.js';
import { recallView, rememberView } from './instanceViewState.js';

test('view state is scoped to an instance and evicted from bounded session memory', () => {
  rememberView('log:a', {level:'warn'});
  assert.deepEqual(recallView('log:a'), {level:'warn'});
  assert.deepEqual(recallView('log:b'), {});
  for (let i=0; i<48; i++) rememberView('files:'+i, {state:'all'});
  assert.deepEqual(recallView('log:a'), {});
});

test('Minecraft levels come from record prefixes, not message content', () => {
  assert.equal(levelOf('[18:10:33] [Render thread/INFO]: no error here'), 'info');
  assert.equal(levelOf('[main/FATAL] Crash'), 'error');
  assert.equal(levelOf('Please report this ERROR later'), 'other');
  assert.equal(levelOf('2025-01-30T16:08:11.003Z WARN: offline'), 'warn');
});
test('stack continuations follow their record, CRLF and original line numbers survive filtering', () => {
  const rows = splitLog('[main/ERROR] Bad\r\n\tat demo.Frame\r\nCaused by: demo\r\n[INFO] Good\r\n');
  assert.deepEqual(filterLog(rows, 'DEMO', 'error').map(x => x.number), [2,3]);
  assert.equal(filterLog(rows, '', 'info')[0].number, 4);
  assert.deepEqual(splitLog(''), []);
  assert.equal(filterLog(rows, 'no hit', 'all').length, 0);
});
test('filter and clipboard input only contain the redacted buffer', () => {
  const text = redact('[main/INFO] bearer example-secret', ['example-secret']);
  const rows = splitLog(text);
  assert.equal(filterLog(rows, 'example-secret', 'all').length, 0);
  assert.ok(rows.map(v => v.text).join('\n').includes('[redacted]'));
});
test('large logs have a bounded render window, including after a filter shrinks them', () => {
  const [start, end] = visibleRange(15000, 90000, 240);
  assert.ok(end - start <= 28);
  assert.ok(start <= 4500 && end >= 4512);
  assert.deepEqual(visibleRange(2, 90000, 240), [0,2]);
  assert.deepEqual(visibleRange(0, 0, 0), [0,0]);
});
