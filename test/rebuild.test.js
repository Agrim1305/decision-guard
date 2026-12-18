import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRebuild, syncResult, ensureIndexedWith, rebuildClaimKey } from '../src/indexer/rebuild.js';
import { needsRebuild, REBUILD_RETRY_MS } from '../src/indexer/record.js';
import { pickDecisions, panelView } from '../src/check/service.js';
import { syncOrBackfill, describeSync } from '../src/check/freshness.js';
import { makeStore, makeDeps } from './helpers.js';

const T0 = Date.parse('2026-12-18T06:00:00Z');
const MIN = 60_000;

// An in-memory site for the rebuild procedure.
function site({ pages = [], records = [], fail = false } = {}) {
  const st = { meta: undefined, records: [...records] };
  const deps = {
    listPages: async () => { if (fail) throw new Error('Confluence 503'); return pages; },
    indexPage: async () => 'ok',
    listRecords: async () => st.records,
    removePage: async (id) => { st.records = st.records.filter((r) => r.pageId !== id); },
    writeMeta: async (m) => { st.meta = m; },
    now: () => T0,
  };
  return { st, deps };
}

test('a rebuild that finds 0 decision pages completes: meta written, sample mode stays, footer shows a real time', async () => {
  const { st, deps } = site();
  const results = await runRebuild(deps);
  assert.deepEqual(results, { ok: 0, malformed: 0, failed: 0, skipped: 0, removed: 0 });
  assert.equal(st.meta.finishedAt, new Date(T0).toISOString());
  assert.equal(st.meta.found, 0);
  assert.deepEqual(syncResult(results), { ok: true, error: null });

  // Not re-queued: finished, however long ago.
  assert.equal(needsRebuild(st.meta, T0 + 5 * MIN), false);
  assert.equal(needsRebuild(st.meta, T0 + 24 * 60 * MIN), false);

  // Still sample mode (no real decisions), and the footer reports the rebuild time.
  assert.equal(pickDecisions(st.records).sample, true);
  const store = makeStore(st.records);
  await store.kv.set('meta:rebuild', st.meta);
  const deps2 = { ...makeDeps(store, { text: 'Switch STT to self-hosted Whisper' }), now: () => T0 + 7 * MIN };
  const v = await panelView(deps2, { issueId: '1', issueKey: 'X-1' });
  assert.equal(v.sample, true);
  assert.equal(v.state, 'review');
  assert.equal(v.freshness, 'Decisions last synced 7 min ago');
});

test('a rebuild that finds 0 pages removes every previously indexed decision', async () => {
  const { st, deps } = site({ records: [{ pageId: 'p1', status: 'ok', decision: { id: 'DEC-1' } }] });
  const results = await runRebuild(deps);
  assert.equal(results.removed, 1);
  assert.deepEqual(st.records, []);
});

test('a failed search is not a completed rebuild: no meta, no removals, retried after the window', async () => {
  const { st, deps } = site({ fail: true, records: [{ pageId: 'p1', status: 'ok', decision: { id: 'DEC-1' } }] });
  await assert.rejects(runRebuild(deps), /503/);
  assert.equal(st.meta, undefined);
  assert.equal(st.records.length, 1);
  const requested = { requestedAt: new Date(T0).toISOString() };
  assert.equal(needsRebuild(requested, T0 + 5 * MIN), false);
  assert.equal(needsRebuild(requested, T0 + REBUILD_RETRY_MS + 1), true);
  assert.deepEqual(syncResult({ failed: 2 }), { ok: false, error: '2 decision page(s) could not be indexed' });
});

test('concurrent rebuild requests are deduplicated: one queue push per window', async () => {
  const claimed = new Set();
  let pushes = 0;
  const deps = (now) => ({
    getMeta: async () => { await new Promise((r) => setTimeout(r, 1)); return undefined; }, // every caller sees "never built"
    claim: async (k) => { await new Promise((r) => setTimeout(r, 1)); if (claimed.has(k)) return false; claimed.add(k); return true; },
    requestReindex: async () => { pushes++; },
    now: () => now, windowMs: REBUILD_RETRY_MS,
  });
  const res = await Promise.all(Array.from({ length: 10 }, () => ensureIndexedWith(deps(T0))));
  assert.equal(res.filter(Boolean).length, 1);
  assert.equal(pushes, 1);

  // Same window, later: still none. Next window with nothing finished: one more (retry).
  assert.equal(await ensureIndexedWith(deps(T0 + 1000)), false);
  const nextWindow = (Math.floor(T0 / REBUILD_RETRY_MS) + 1) * REBUILD_RETRY_MS;
  assert.equal(await ensureIndexedWith(deps(nextWindow)), true);
  assert.equal(pushes, 2);
  assert.notEqual(rebuildClaimKey(T0, REBUILD_RETRY_MS), rebuildClaimKey(nextWindow, REBUILD_RETRY_MS));
});

test('no request at all once a rebuild has finished', async () => {
  let pushes = 0;
  const ran = await ensureIndexedWith({
    getMeta: async () => ({ finishedAt: new Date(T0).toISOString() }), claim: async () => true,
    requestReindex: async () => { pushes++; }, now: () => T0 + 99 * MIN, windowMs: REBUILD_RETRY_MS,
  });
  assert.equal(ran, false);
  assert.equal(pushes, 0);
});
