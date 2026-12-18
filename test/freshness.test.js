import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeSync, recordSyncValue } from '../src/check/freshness.js';
import { panelView, SYNC_KEY } from '../src/check/service.js';
import { makeStore, makeDeps } from './helpers.js';

const now = 10_000_000_000;
const min = 60_000;

test('describeSync: N min ago, failure shown instead, never synced', () => {
  assert.equal(describeSync({ ok: true, at: now - 7 * min }, now), 'Decisions last synced 7 min ago');
  assert.equal(describeSync({ ok: true, at: now - 10_000 }, now), 'Decisions last synced less than 1 min ago');
  assert.equal(describeSync({ ok: true, at: now - 300 * min }, now), 'Decisions last synced 5 h ago');
  assert.equal(describeSync({ ok: false, at: now, lastOkAt: now - 90 * min, error: 'Confluence 503' }, now),
    'Decisions sync failed: Confluence 503. Last successful sync: 90 min ago.');
  assert.equal(describeSync({ ok: false, at: now, lastOkAt: null, error: 'x' }, now), 'Decisions sync failed: x.');
  assert.match(describeSync(undefined, now), /not been synced/);
});

test('recordSyncValue keeps the last good time across failures', () => {
  const a = recordSyncValue(undefined, true, null, 100);
  const b = recordSyncValue(a, false, 'boom', 200);
  assert.deepEqual(b, { ok: false, at: 200, lastOkAt: 100, error: 'boom' });
  assert.equal(recordSyncValue(b, true, null, 300).error, null);
});

test('panel view carries the freshness line, failure replacing it', async () => {
  const store = makeStore();
  const deps = { ...makeDeps(store, { text: 'Add CSV export for action items' }), now: () => now };
  await store.kv.set(SYNC_KEY, { ok: true, at: now - 3 * min });
  assert.equal((await panelView(deps, { issueId: '1', issueKey: 'X-1' })).freshness, 'Decisions last synced 3 min ago');
  await store.kv.set(SYNC_KEY, { ok: false, at: now, lastOkAt: null, error: 'Confluence 403' });
  assert.match((await panelView(deps, { issueId: '1', issueKey: 'X-1' })).freshness, /^Decisions sync failed: Confluence 403/);
});

test('a site with no meta:sync is backfilled from its last completed full rebuild', async () => {
  const { syncOrBackfill } = await import('../src/check/freshness.js');
  const rebuild = { finishedAt: '2026-12-18T04:35:00.000Z', found: 15 };
  const at = Date.parse(rebuild.finishedAt);
  assert.deepEqual(syncOrBackfill(undefined, rebuild), { ok: true, at, lastOkAt: at, error: null });
  assert.equal(describeSync(syncOrBackfill(undefined, rebuild), at + 12 * min), 'Decisions last synced 12 min ago');
  const real = { ok: false, at: 5, lastOkAt: 1, error: 'x' };
  assert.equal(syncOrBackfill(real, rebuild), real);              // a real sync record always wins
  assert.equal(syncOrBackfill(undefined, { requestedAt: 'T' }), undefined); // requested, never finished
  assert.equal(syncOrBackfill(undefined, undefined), undefined);

  // End to end through the panel: only meta:rebuild exists.
  const store = makeStore();
  const deps = { ...makeDeps(store, { text: 'Add CSV export' }), now: () => at + 4 * min };
  await store.kv.set('meta:rebuild', rebuild);
  assert.equal((await panelView(deps, { issueId: '1', issueKey: 'X-1' })).freshness, 'Decisions last synced 4 min ago');
});
