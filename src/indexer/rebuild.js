// The full rebuild, as resumable batches. Forge calls are injected, so this is tested without Forge.
//
// One invocation processes pages until its time budget is used, saves a cursor, and queues a
// continuation. The run is "completed" only when the last batch has written finishedAt. Unchanged pages
// (same version as the version map) are skipped without fetching their body. Pages that were not seen in
// a completed run are removed at the end, never mid-run.
import { needsRebuild, REBUILD_STALE_MS, PARSER_VERSION } from './record.js';

export const RUN_TTL = { unit: 'DAYS', value: 7 };
const ZERO = { ok: 0, malformed: 0, failed: 0, skipped: 0, removed: 0 };
const seenKey = (runId, n) => `seen:${runId}:${n}`;

// d: {
//   meta{get,set}            meta:rebuild, which holds { finishedAt, requestedAt, run }
//   claim(key) -> bool       atomic first-caller-wins
//   searchPage(cursor) -> { pages: [{id, version, title}], next, total }   (throws if the search fails)
//   versions                 a VersionMap
//   indexPage(page, versions) -> 'ok'|'malformed'|'failed'|'skipped'|'removed'   (the only call that fetches a body)
//   listRecords()            only used once, to migrate an index that predates the version map
//   removePage(id)           delete one page's record
//   kv{get,set}              holds the seen-id chunks (set takes a ttl option)
//   refreshState(versions)   called once per batch that changed anything: bumps meta:index
//   enqueue(body)            queue the next batch
//   now(), budgetMs
// }
// body: the continuation message { runId, n }, or undefined for a start/resume (scheduled, manual, first run).
export async function runBatch(d, body) {
  const t0 = d.now();
  const meta = (await d.meta.get()) || {};
  let run = meta.run;

  if (body?.runId) {
    if (!run || run.id !== body.runId || run.n !== body.n) return { status: 'stale' }; // already consumed, or the run is gone
  } else if (run && d.now() - run.updatedAt < REBUILD_STALE_MS) {
    return { status: 'busy', run }; // a continuation is pending; do not start a second run
  }
  if (!run) run = { id: String(d.now()), startedAt: d.now(), n: 0, cursor: null, ordinal: 0, processed: 0, total: null, results: { ...ZERO } };

  // One winner per (run, batch number): duplicate deliveries and a resume racing a late message lose here.
  if (!(await d.claim(`lock:run:${run.id}:${run.n}`))) return { status: 'busy', run };
  run = { ...run, n: run.n + 1, updatedAt: d.now() };
  const checkpoint = async (extra = {}) => {
    run = { ...run, ...extra, updatedAt: d.now() };
    await Promise.all([d.versions.flush(), d.meta.set({ ...meta, run })]);
  };
  await checkpoint();

  await d.versions.loadAll();
  if (run.legacy === undefined) run.legacy = d.versions.size === 0; // an index built before the map existed
  let changed = 0;
  const finishBatch = async () => { if (changed) await d.refreshState(d.versions); };
  const overBudget = () => d.now() - t0 >= d.budgetMs;

  for (;;) {
    const page = await d.searchPage(run.cursor);
    await d.kv.set(seenKey(run.id, run.ordinal), page.pages.map((p) => p.id), { ttl: RUN_TTL });
    const results = { ...run.results };
    for (const p of page.pages) {
      const known = d.versions.get(p.id);
      if (known && known.v === p.version && known.s !== 'failed' && known.p === PARSER_VERSION) { results.skipped++; continue; }
      if (overBudget()) { // stop mid-page: the cursor stays on this page, finished pages are skipped when it is read again
        await checkpoint({ results });
        await finishBatch();
        await d.enqueue({ runId: run.id, n: run.n });
        return { status: 'continued', run };
      }
      const outcome = await d.indexPage(p, d.versions);
      results[outcome] = (results[outcome] || 0) + 1;
      if (outcome !== 'skipped') changed++;
    }
    const last = !page.next;
    await checkpoint({ results, cursor: page.next, ordinal: run.ordinal + 1, processed: run.processed + page.pages.length, total: page.total ?? run.total });
    if (last) break;
    if (overBudget()) { await finishBatch(); await d.enqueue({ runId: run.id, n: run.n }); return { status: 'continued', run }; }
  }

  // Every page was seen. Whatever the index holds that the search never returned is gone.
  const seen = new Set();
  const chunks = await Promise.all(Array.from({ length: run.ordinal }, (_, i) => d.kv.get(seenKey(run.id, i))));
  for (const c of chunks) for (const id of c || []) seen.add(String(id));
  const known = new Set(d.versions.ids());
  if (run.legacy) for (const r of await d.listRecords()) known.add(String(r.pageId));
  const results = { ...run.results };
  for (const id of known) {
    if (seen.has(id)) continue;
    await d.removePage(id);
    d.versions.delete(id);
    results.removed++;
    changed++;
  }
  await d.versions.flush();
  await finishBatch();
  // An empty site still completes: an empty index is a finished index, not a missing one.
  await d.meta.set({ finishedAt: new Date(d.now()).toISOString(), found: seen.size, results, requestedAt: meta.requestedAt, run: null });
  return { status: 'finished', results };
}

export const syncResult = (results) => (results.failed
  ? { ok: false, error: `${results.failed} decision page(s) could not be indexed` }
  : { ok: true, error: null });

// Queue a rebuild if none has ever completed and none was requested recently. claim(key) is an
// atomic "first caller wins" per key; the key changes every retry window, so concurrent callers in
// one window produce exactly one request, and a lost request is retried in the next window.
export const rebuildClaimKey = (now, windowMs) => `lock:rebuild:${Math.floor(now / windowMs)}`;

export async function ensureIndexedWith({ getMeta, claim, requestReindex, now, windowMs }) {
  if (!needsRebuild(await getMeta(), now())) return false;
  if (!(await claim(rebuildClaimKey(now(), windowMs)))) return false;
  await requestReindex();
  return true;
}
