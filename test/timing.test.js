import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure, timed, setCache, parseLine, percentile, summarize } from '../src/check/timing.js';
import { panelView } from '../src/check/service.js';
import { makeStore, makeDeps } from './helpers.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('measure logs one structured line: total, storage, api, cache; failures logged as ok:false', async () => {
  const lines = [];
  await measure('panel', async () => {
    await timed('storage', () => sleep(15));
    await timed('api', () => sleep(30));
    setCache(true);
  }, (l) => lines.push(l));
  assert.equal(lines.length, 1);
  const e = JSON.parse(lines[0]);
  assert.equal(e.ev, 'dg.check');
  assert.equal(e.surface, 'panel');
  assert.equal(e.cache, 'hit');
  assert.ok(e.storage_ms >= 10 && e.api_ms >= 25 && e.total_ms >= e.storage_ms + e.api_ms - 2, lines[0]);

  await assert.rejects(measure('mcp_check', async () => { throw new Error('x'); }, (l) => lines.push(l)));
  assert.equal(JSON.parse(lines[1]).ok, false);
  assert.equal(JSON.parse(lines[1]).cache, 'miss'); // uncached surfaces report miss
});

test('timed outside a check just runs the call', async () => {
  assert.equal(await timed('storage', async () => 5), 5);
});

test('a real check logs hit/miss and never contains ticket text', async () => {
  const lines = [];
  const text = 'Switch STT to self-hosted Whisper SECRET-TICKET-WORDS';
  const store = makeStore();
  const deps = { ...makeDeps(store, { text }), onCache: setCache };
  deps.kv = { get: (k) => timed('storage', async () => store.kv.get(k)), set: (k, v) => store.kv.set(k, v) };
  for (let i = 0; i < 2; i++) await measure('panel', () => panelView(deps, { issueId: '1', issueKey: 'KEY-123' }), (l) => lines.push(l));
  assert.deepEqual(lines.map((l) => JSON.parse(l).cache), ['miss', 'hit']);
  for (const l of lines) assert.equal(/SECRET|Whisper|KEY-123|DEC-/.test(l), false, l);
});

test('percentile (nearest rank) and summarize by surface', () => {
  const xs = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(percentile(xs, 50), 50);
  assert.equal(percentile(xs, 95), 100);
  assert.equal(percentile([], 50), null);
  const mk = (surface, total, cache = 'miss') => ({ surface, total_ms: total, storage_ms: 1, api_ms: 2, cache });
  const rows = summarize([mk('panel', 100), mk('panel', 300, 'hit'), mk('mcp_check', 50)]);
  const by = Object.fromEntries(rows.map((r) => [r.group, r]));
  assert.equal(by.all.n, 3);
  assert.equal(by.panel.hits, 1);
  assert.equal(by.panel.total.p95, 300);
  assert.equal(by.mcp_check.total.p50, 50);
});

test('parseLine finds the JSON behind any forge logs prefix and ignores other lines', () => {
  const json = JSON.stringify({ ev: 'dg.check', surface: 'panel', total_ms: 12, storage_ms: 3, api_ms: 4, cache: 'hit', ok: true });
  assert.equal(parseLine(`2026-12-18T10:00:00.000Z  INFO  abc123  ${json}`).total_ms, 12);
  assert.equal(parseLine(json).surface, 'panel');
  assert.equal(parseLine('2026-12-18 INFO indexer page 1 -> ok'), null);
  assert.equal(parseLine('{"ev":"dg.check", broken'), null);
});
