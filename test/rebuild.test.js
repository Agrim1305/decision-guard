import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBatch, syncResult, ensureIndexedWith, rebuildClaimKey } from '../src/indexer/rebuild.js';
import { needsRebuild, REBUILD_RETRY_MS, REBUILD_STALE_MS } from '../src/indexer/record.js';
import { pickDecisions, panelView } from '../src/check/service.js';
import { syncOrBackfill, describeSync, indexingLine } from '../src/check/freshness.js';
import { makeStore, makeDeps } from './helpers.js';
import { makeSite } from './site.js';

const T0 = Date.parse('2026-12-18T06:00:00Z');
const MIN = 60_000;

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

// ---- the resumable rebuild, against an in-memory Confluence of 1,000 pages ----
// Costs are the measured ones: a search page 143 ms, a changed page 880 ms, a KVS call 198 ms.
const COSTS = { search: 143, page: 880, kv: 198 };
const BIG = () => makeSite({ pages: 1000, budgetMs: 0.6 * 300_000, costs: COSTS });

test('1,000 pages complete across several invocations, each inside its time budget; "completed" only at the end', async () => {
  const site = BIG();
  const first = await site.step();
  assert.equal(first.status, 'continued');
  assert.equal(site.queue.length, 1);
  let meta = site.kv.get('meta:rebuild');
  assert.equal(meta.finishedAt, undefined, 'a batch that queued a continuation has not finished');
  assert.ok(meta.run.processed > 0 && meta.run.processed < 1000);
  assert.equal(needsRebuild(meta, site.t), false, 'a run that is making progress is not re-requested');
  assert.match(indexingLine(meta.run, site.t, REBUILD_STALE_MS), /^Indexing: \d+ of 1000 pages$/);

  const outs = [first, ...(await site.drain(false))];
  assert.ok(outs.length >= 5, `expected several invocations, got ${outs.length}`);
  assert.deepEqual(outs.slice(0, -1).map((o) => o.status), outs.slice(0, -1).map(() => 'continued'));
  assert.equal(outs.at(-1).status, 'finished');
  for (const o of outs) assert.ok(o.ms < 300_000, `an invocation took ${o.ms} ms, over the 300 s timeout`);
  meta = site.kv.get('meta:rebuild');
  assert.ok(meta.finishedAt);
  assert.equal(meta.run, null);
  assert.equal(indexingLine(meta.run, site.t, REBUILD_STALE_MS), null, 'no "Indexing" line once finished');
  assert.equal(site.records.size, 1000);
  assert.equal(site.totalFetches, 1000);
  assert.equal(outs.at(-1).results.ok, 1000);
  assert.equal(site.kv.get('meta:index').sample, false);
});

test('a second run with nothing changed fetches zero page bodies', async () => {
  const site = BIG();
  await site.drain();
  site.resetCounters();
  const outs = await site.drain();
  assert.equal(site.totalFetches, 0);
  assert.equal(outs.at(-1).status, 'finished');
  assert.equal(outs.at(-1).results.skipped, 1000);
  assert.equal(outs.at(-1).ms < 300_000, true);
});

test('one edited page triggers exactly one fetch', async () => {
  const site = BIG();
  await site.drain();
  site.resetCounters();
  site.confluence.get('617').version = 2;
  await site.drain();
  assert.deepEqual([...site.fetches], [['617', 1]]);
  assert.equal(site.records.get('617').lastIndexedVersion, 2);
});

test('a run killed mid-way resumes from its cursor, not from the start', async () => {
  const site = makeSite({ pages: 1000, budgetMs: 0.6 * 300_000, costs: COSTS, killAfterFetches: 430 });
  await site.step();
  await site.step(site.queue.shift());
  await assert.rejects(site.step(site.queue.shift()), /killed/); // dies in the third batch, before queuing a fourth
  const saved = site.kv.get('meta:rebuild').run;
  assert.ok(saved.cursor && Number(saved.cursor) >= 400, `cursor saved at ${saved.cursor}`);
  // Too soon: the run looks alive, so a second starter does nothing.
  assert.equal((await site.step()).status, 'busy');
  // Gone quiet: the hourly reconcile resumes it.
  site.t += REBUILD_STALE_MS + 1;
  site.killAfterFetches = Infinity;
  site.searchCursors = [];
  const outs = await site.drain();
  assert.equal(outs.at(-1).status, 'finished');
  assert.equal(site.searchCursors[0], saved.cursor, 'resumed at the saved cursor');
  assert.equal(site.records.size, 1000);
  // Only the unflushed tail of the killed search page (at most 50 pages) is fetched twice.
  assert.ok(site.totalFetches <= 1000 + 50, `${site.totalFetches} fetches`);
});

test('a deleted page is removed only after a completed run, never mid-run', async () => {
  const site = BIG();
  await site.drain();
  site.confluence.delete('3');
  const first = await site.step();
  assert.equal(first.status, 'finished', 'unchanged pages are skipped, so this run fits one invocation');
  assert.equal(site.records.has('3'), false);

  // Now a run that cannot finish in one invocation: the deleted page stays until the last batch.
  const slow = BIG();
  await slow.drain();
  slow.confluence.delete('5');
  for (const id of slow.confluence.keys()) slow.confluence.get(id).version = 2; // every page changed: a long run
  const part = await slow.step();
  assert.equal(part.status, 'continued');
  assert.equal(slow.records.has('5'), true, 'still indexed while the run is in progress');
  assert.ok(slow.versions.get('5'));
  const outs = await slow.drain(false);
  assert.equal(outs.at(-1).status, 'finished');
  assert.equal(slow.records.has('5'), false);
  assert.equal(slow.versions.get('5'), undefined);
  assert.equal(outs.at(-1).results.removed, 1);
});

test('a duplicate or late continuation does nothing; two starters produce one run', async () => {
  const site = BIG();
  await site.step();
  const body = site.queue[0];
  assert.equal((await site.step(body)).status, 'continued');
  assert.equal((await site.step(body)).status, 'stale', 'the same message delivered twice');
  assert.equal((await site.step({ runId: 'nope', n: 1 })).status, 'stale');
  assert.equal((await site.step()).status, 'busy');
});

test('an empty site completes and stays in sample mode; a failed search is not completed', async () => {
  const empty = makeSite({ pages: 0 });
  const out = await empty.step();
  assert.equal(out.status, 'finished');
  assert.equal(empty.kv.get('meta:rebuild').found, 0);
  assert.equal(needsRebuild(empty.kv.get('meta:rebuild'), empty.t + 24 * 60 * MIN), false);

  const broken = makeSite({ pages: 100 });
  broken.deps.searchPage = async () => { throw new Error('Confluence 503'); };
  await assert.rejects(broken.step(), /503/);
  assert.equal(broken.kv.get('meta:rebuild').finishedAt, undefined);
  assert.equal(broken.records.size, 0);
});

test('an index built before the version map existed is migrated, and its deleted pages are removed', async () => {
  const site = makeSite({ pages: 3 });
  for (const id of ['1', '2', '3', '99']) site.records.set(id, { pageId: id, status: 'ok', lastIndexedVersion: 1, decision: { id: `DEC-${id}` } });
  const out = await site.step();
  assert.equal(out.status, 'finished');
  assert.equal(site.records.has('99'), false);
  assert.equal(site.versions.get('99'), undefined);
});

test('pages stored by an older parser are fetched and parsed again, even at the same Confluence version', async () => {
  const site = makeSite({ pages: 100 });
  await site.drain();
  site.resetCounters();
  for (const id of site.confluence.keys()) { const e = site.versions.get(id); site.versions.set(id, { ...e, p: 1 }); } // written by parser 1
  await site.versions.flush();
  site.t += 1000; // zero-cost clock: a later run gets its own id, as it does in real time
  await site.drain();
  assert.equal(site.totalFetches, 100, 'all re-read once');
  site.resetCounters();
  site.t += 1000;
  await site.drain();
  assert.equal(site.totalFetches, 0, 'then skipped again');
});
