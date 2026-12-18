// Forge glue for the decision index: Confluence reads, KVS storage, queue-based rebuild.
// The decisions about WHAT to store live in src/indexer (pure, unit-tested).
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { Queue } from '@forge/events';
import { recordSyncValue } from '../../../src/check/freshness.js';
import { SYNC_KEY, REBUILD_KEY, pickDecisions } from '../../../src/check/service.js';
import { describeSync, syncOrBackfill } from '../../../src/check/freshness.js';
import { SAMPLE_BANNER } from '../../../src/sample/index.js';
import { timed } from '../../../src/check/timing.js';
import { buildRecord, failedRecord, isStale, pageKey, DECISION_LABEL, REBUILD_RETRY_MS } from '../../../src/indexer/record.js';
import { visiblePages, isAdminResponse } from '../../../src/indexer/visibility.js';
import { runRebuild, syncResult, ensureIndexedWith } from '../../../src/indexer/rebuild.js';

const META_KEY = REBUILD_KEY;
export const GEN_KEY = 'meta:gen';
// Last sync outcome, shown in the panel footer and on the index page.
export const recordSync = async (ok, error) =>
  kvs.set(SYNC_KEY, recordSyncValue(await kvs.get(SYNC_KEY), ok, error, Date.now()));
const bumpGen = () => kvs.set(GEN_KEY, Date.now());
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
// eventVersion (from a trigger payload) lets us skip without any API call.
export async function indexPage(pageId, eventVersion, titleHint) {
  const prev = await kvs.get(pageKey(pageId));
  if (eventVersion && isStale(prev, eventVersion)) return 'skipped';
  const now = new Date().toISOString();
  try {
    const page = await confluenceGet(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
    if (!page) { await kvs.delete(pageKey(pageId)); await bumpGen(); return 'removed'; }
    if (isStale(prev, page.version.number)) return 'skipped';
    const labelRes = await confluenceGet(route`/wiki/api/v2/pages/${pageId}/labels?limit=250`);
    const rec = buildRecord({ page, labels: (labelRes?.results || []).map((l) => l.name), now });
    // Re-read just before writing so a slower, older invocation cannot overwrite a newer version.
    if (isStale(await kvs.get(pageKey(pageId)), page.version.number)) return 'skipped';
    if (rec.remove) { await kvs.delete(pageKey(pageId)); await bumpGen(); return 'removed'; }
    await kvs.set(pageKey(pageId), rec);
    await bumpGen();
    return rec.status;
  } catch (e) {
    await kvs.set(pageKey(pageId), failedRecord(prev, pageId, e.message, now, titleHint));
    return 'failed';
  }
}

// Every labelled decision page: [{ id, version }], paginated by cursor.
async function listDecisionPages() {
  const cql = `type = page AND label = "${DECISION_LABEL}"`;
  const out = [];
  let cursor = null;
  do {
    const res = await confluenceGet(cursor
      ? route`/wiki/rest/api/search?cql=${cql}&limit=50&expand=content.version&cursor=${cursor}`
      : route`/wiki/rest/api/search?cql=${cql}&limit=50&expand=content.version`);
    for (const r of res?.results || []) out.push({ id: r.content.id, version: r.content.version?.number, title: r.content.title });
    const next = res?._links?.next;
    cursor = next ? new URL(next, 'https://x').searchParams.get('cursor') : null;
  } while (cursor);
  return out;
}

// Full rebuild: index everything the CQL finds, drop index entries for pages that are gone or unlabelled.
export async function rebuildAll() {
  try {
    const results = await runRebuild({
      listPages: listDecisionPages,
      indexPage: (p) => indexPage(p.id, p.version, p.title),
      listRecords,
      removePage: async (id) => { await kvs.delete(pageKey(id)); await bumpGen(); },
      writeMeta: (meta) => kvs.set(META_KEY, meta),
      now: Date.now,
    });
    // Pages that failed to index keep their last good decision but the sync is not clean.
    const { ok, error } = syncResult(results);
    await recordSync(ok, error);
    return results;
  } catch (e) {
    // e.g. Confluence unavailable on this site. Keep what is indexed, say so, and do not retry in a loop.
    console.error(`rebuild failed: ${e.message}`);
    await recordSync(false, e.message);
    return { error: e.message };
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
    freshness: describeSync(syncOrBackfill(sync, meta)),
    sample: pickDecisions(records).sample, banner: SAMPLE_BANNER,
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

// What the index page shows this viewer: numbers for everyone, rows only for pages they can open.
export async function indexView() {
  const [status, visible, isAdmin] = await Promise.all([indexStatus(), visibleDecisionPageIds(), isSiteAdmin()]);
  return { ...status, ...visiblePages(status.pages, visible), isAdmin };
}
