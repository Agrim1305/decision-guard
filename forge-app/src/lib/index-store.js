// Forge glue for the decision index: Confluence reads, KVS storage, queue-based rebuild.
// The decisions about WHAT to store live in src/indexer (pure, unit-tested).
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { Queue } from '@forge/events';
import { recordSyncValue } from '../../../src/check/freshness.js';
import { SYNC_KEY, REBUILD_KEY, INDEX_KEY, pickDecisions } from '../../../src/check/service.js';
import { describeSync, syncOrBackfill, indexingLine } from '../../../src/check/freshness.js';
import { SAMPLE_BANNER } from '../../../src/sample/index.js';
import { timed } from '../../../src/check/timing.js';
import { buildRecord, failedRecord, isStale, pageKey, PARSER_VERSION, DECISION_LABEL, REBUILD_RETRY_MS, REBUILD_STALE_MS } from '../../../src/indexer/record.js';
import { visiblePages, isAdminResponse } from '../../../src/indexer/visibility.js';
import { listAudit, listReviews } from './review-store.js';
import { nextDecisionNumber, draftReplacement } from '../../../src/check/revisit.js';
import { overview } from '../../../src/check/overview.js';
import { runBatch, syncResult, ensureIndexedWith } from '../../../src/indexer/rebuild.js';
import { VersionMap } from '../../../src/indexer/versions.js';

const META_KEY = REBUILD_KEY;
// Fraction of the rebuild function's timeoutSeconds (300) one batch may use before it queues a continuation.
const BUDGET_MS = 0.6 * 300 * 1000;
// Last sync outcome, shown in the panel footer and on the index page.
export const recordSync = async (ok, error) =>
  kvs.set(SYNC_KEY, recordSyncValue(await kvs.get(SYNC_KEY), ok, error, Date.now()));
const versionMap = () => new VersionMap({ get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v) });

// meta:index = { gen, sample }: what a check needs to know, in one read. Written whenever the index changed.
export async function refreshState(versions) {
  const prev = await kvs.get(INDEX_KEY);
  await kvs.set(INDEX_KEY, { gen: Math.max(Date.now(), (prev?.gen || 0) + 1), sample: !versions.hasReal() });
}

// Read by every check. An install that predates meta:index gets it computed once from its records.
export async function readState() {
  const state = await timed('storage', () => kvs.get(INDEX_KEY));
  if (state) return state;
  const fresh = { gen: Date.now(), sample: pickDecisions(await listRecords()).sample };
  await kvs.set(INDEX_KEY, fresh);
  return fresh;
}
const reindexQueue = new Queue({ key: 'reindex' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET a Confluence route as the app. Retries 429/5xx with backoff (Retry-After honoured, capped).
// Returns parsed JSON, or null on 404. Throws after 3 attempts.
async function confluenceGet(path) {
  for (let attempt = 1; ; attempt++) {
    const res = await api.asApp().requestConfluence(path, { headers: { Accept: 'application/json' } });
    if (res.status === 404) return null;
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(Math.min(Number(res.headers.get('retry-after')) * 1000 || 500 * 2 ** attempt, 5000));
      continue;
    }
    throw new Error(`Confluence ${res.status} for ${path.value ?? 'request'}`);
  }
}

// Re-parse one page. Safe to call any number of times: pageId + version is the idempotency key.
// eventVersion (from a trigger payload) lets us skip without any API call. versions: the rebuild's
// VersionMap, which it flushes itself; without one (a page event) the single shard is read and written here.
export async function indexPage(pageId, eventVersion, titleHint, versions, { relabel = false } = {}) {
  const own = !versions;
  const vm = versions || versionMap();
  if (own) await vm.load(pageId);
  const done = async (outcome) => { if (own && vm.dirty.size) { await vm.flush(); await refreshStateFromShards(vm); } return outcome; };
  const prev = await kvs.get(pageKey(pageId));
  if (eventVersion && isStale(prev, eventVersion)) return 'skipped';
  // relabel: a label was added or removed. That does not change the page version, so re-decide from the labels.
  const same = (rec, v) => !relabel && isStale(rec, v);
  const now = new Date().toISOString();
  try {
    const page = await confluenceGet(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
    if (!page) { await kvs.delete(pageKey(pageId)); vm.delete(pageId); return done('removed'); }
    const v = page.version.number;
    if (same(prev, v)) { vm.set(pageId, { v, s: prev.status, r: prev.decision ? 1 : 0, p: PARSER_VERSION }); return done('skipped'); }
    const labelRes = await confluenceGet(route`/wiki/api/v2/pages/${pageId}/labels?limit=250`);
    const rec = buildRecord({ page, labels: (labelRes?.results || []).map((l) => l.name), now });
    // Re-read just before writing so a slower, older invocation cannot overwrite a newer version.
    if (same(await kvs.get(pageKey(pageId)), v)) return 'skipped';
    if (rec.remove) { await kvs.delete(pageKey(pageId)); vm.delete(pageId); return done('removed'); }
    await kvs.set(pageKey(pageId), rec);
    vm.set(pageId, { v, s: rec.status, r: rec.decision ? 1 : 0, p: PARSER_VERSION });
    return done(rec.status);
  } catch (e) {
    await kvs.set(pageKey(pageId), failedRecord(prev, pageId, e.message, now, titleHint));
    vm.set(pageId, { v: prev?.lastIndexedVersion || 0, s: 'failed', r: prev?.decision ? 1 : 0, p: PARSER_VERSION });
    return done('failed');
  }
}

// A page event touched one shard. The mode (sample or real) depends on every shard, so load the rest.
async function refreshStateFromShards(vm) {
  await vm.loadAll();
  await refreshState(vm);
}

// One page of labelled decision pages: { pages: [{id, version, title}], next, total }, by CQL cursor.
// total is the search's own count, which is what "Indexing: N of M" shows.
async function searchPage(cursor) {
  const cql = `type = page AND label = "${DECISION_LABEL}"`;
  const res = await confluenceGet(cursor
    ? route`/wiki/rest/api/search?cql=${cql}&limit=50&expand=content.version&cursor=${cursor}`
    : route`/wiki/rest/api/search?cql=${cql}&limit=50&expand=content.version`);
  const next = res?._links?.next;
  return {
    pages: (res?.results || []).filter((r) => r.content).map((r) => ({ id: String(r.content.id), version: r.content.version?.number, title: r.content.title })),
    next: next ? new URL(next, 'https://x').searchParams.get('cursor') : null,
    total: Number.isFinite(res?.totalSize) ? res.totalSize : null,
  };
}

// One batch of the full rebuild (a start, a resume, or a queued continuation). Index everything the
// search finds that changed, drop pages that are gone, and say "synced" only when the last batch is done.
export async function rebuildStep(body) {
  try {
    const out = await runBatch({
      meta: { get: () => kvs.get(META_KEY), set: (m) => kvs.set(META_KEY, m) },
      claim, searchPage, versions: versionMap(), listRecords,
      indexPage: (p, versions) => indexPage(p.id, p.version, p.title, versions),
      removePage: (id) => kvs.delete(pageKey(id)),
      kv: { get: (k) => kvs.get(k), set: (k, v, o) => kvs.set(k, v, o) },
      refreshState,
      enqueue: (b) => reindexQueue.push({ body: { reason: 'continue', ...b } }),
      now: Date.now, budgetMs: BUDGET_MS,
    }, body?.runId ? body : undefined);
    if (out.status === 'finished') {
      // Pages that failed to index keep their last good decision but the sync is not clean.
      const { ok, error } = syncResult(out.results);
      await recordSync(ok, error);
    }
    return out;
  } catch (e) {
    // e.g. Confluence unavailable. The run keeps its cursor; the hourly reconcile resumes it once it has gone quiet.
    console.error(`rebuild failed: ${e.message}`);
    await recordSync(false, e.message);
    return { status: 'error', error: e.message };
  }
}

export async function listRecords() {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('page:')).limit(50);
    if (cursor) q = q.cursor(cursor);
    const res = await timed('storage', () => q.getMany());
    out.push(...res.results.map((r) => r.value));
    cursor = res.nextCursor;
  } while (cursor);
  return out;
}

// Queue a rebuild (consumer has a long timeout). Used for "first run" and the manual Re-index button.
export async function requestReindex() {
  await kvs.set(META_KEY, { ...(await kvs.get(META_KEY)), requestedAt: new Date().toISOString() });
  await reindexQueue.push({ body: { reason: 'requested' } });
}

// Atomic first-caller-wins: set returns the previous value, which is undefined only for the first caller.
// If the platform ignored returnValue every caller would win (duplicate rebuilds, never none).
async function claim(key) {
  const prev = await timed('storage', () => kvs.set(key, { at: Date.now() },
    { keyPolicy: 'OVERRIDE', returnValue: 'PREVIOUS', ttl: { unit: 'HOURS', value: 1 } }));
  return prev === undefined || prev === null;
}

// Queue a rebuild if none has ever completed (and none was requested recently). Called on every
// uncached check, so a site that only ever saw page events still gets a full index.
export async function ensureIndexed() {
  const queued = await ensureIndexedWith({
    getMeta: () => timed('storage', () => kvs.get(META_KEY)),
    claim, requestReindex, now: Date.now, windowMs: REBUILD_RETRY_MS,
  });
  if (queued) console.log('rebuild requested');
}

// Index status for the UI / health: counts, per-page rows, and the decisions the engine should load.
export async function indexStatus() {
  const [records, meta, sync] = await Promise.all([listRecords(), kvs.get(META_KEY), kvs.get(SYNC_KEY)]);
  const count = (s) => records.filter((r) => r.status === s).length;
  return {
    indexed: count('ok'), malformed: count('malformed'), failed: count('failed'),
    freshness: indexingLine(meta?.run, Date.now(), REBUILD_STALE_MS) || describeSync(syncOrBackfill(sync, meta)),
    sample: pickDecisions(records).sample, banner: SAMPLE_BANNER,
    records,
    lastIndexedAt: records.map((r) => r.indexedAt).sort().pop() || null,
    rebuild: meta || null,
    pages: records.map((r) => ({ pageId: r.pageId, title: r.title, version: r.lastIndexedVersion, status: r.status, error: r.error, indexedAt: r.indexedAt })),
  };
}

// Ids of the decision pages THIS viewer can open: an as-user search, so Confluence enforces the
// permissions. Returns null if the search fails, which callers treat as "show nothing".
async function visibleDecisionPageIds() {
  const cql = `type = page AND label = "${DECISION_LABEL}"`;
  const ids = new Set();
  try {
    let cursor = null;
    do {
      const res = await timed('api', () => api.asUser().requestConfluence(cursor
        ? route`/wiki/rest/api/search?cql=${cql}&limit=50&cursor=${cursor}`
        : route`/wiki/rest/api/search?cql=${cql}&limit=50`, { headers: { Accept: 'application/json' } }));
      if (!res.ok) return null;
      const body = await res.json();
      for (const r of body.results || []) if (r.content?.id) ids.add(String(r.content.id));
      const next = body._links?.next;
      cursor = next ? new URL(next, 'https://x').searchParams.get('cursor') : null;
    } while (cursor);
    return ids;
  } catch (e) {
    console.error(`viewer page search failed: ${e.message}`);
    return null;
  }
}

// Jira site admin = the viewer holds the Administer Jira permission. Fails closed.
export async function isSiteAdmin() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
    return res.ok && isAdminResponse(await res.json());
  } catch (e) {
    console.error(`admin check failed: ${e.message}`);
    return false;
  }
}

// What the index page shows this viewer: numbers for everyone, rows and revisit items only for pages they can open.
export async function indexView() {
  const [status, visible, isAdmin, audit, reviews, used] = await Promise.all([indexStatus(), visibleDecisionPageIds(), isSiteAdmin(), listAudit(), listReviews(), kvs.get('meta:used')]);
  const { records, ...rest } = status;
  const byId = new Map(records.filter((r) => r.decision).map((r) => [r.decision.id, r.decision]));
  const next = nextDecisionNumber([...byId.keys()]);
  const today = new Date().toISOString().slice(0, 10);
  const ov = overview({ records, visibleIds: visible, audit, reviews, agentUsed: !!used });
  const pressure = ov.pressure.map(({ tickets, options, ...p }) => ({
    ...p,
    ...(p.signal === 'Revisit' && { draft: draftReplacement({ decision: byId.get(p.id), item: { challenges: p.conflicts, tickets, agentChecks: p.agentChecks, options, reviews: p.reviews }, nextNumber: next, today }) }),
  }));
  const drafts = new Map(pressure.filter((p) => p.draft).map((p) => [p.id, p.draft]));
  const insight = { ...ov.insight, lines: ov.insight.lines.map((l) => ({ ...l, draft: drafts.get(l.id) })) };
  const { pages, ...status2 } = rest;
  const shown = visiblePages(pages, visible);
  return { ...status2, hidden: shown.hidden, unchecked: shown.unchecked, isAdmin, insight, health: ov.health, trend: ov.trend, activity: ov.activity, checklist: ov.checklist, pressure, rows: ov.rows };
}
