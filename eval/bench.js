// Scale benchmark on SYNTHETIC decisions. Not part of CI.
//
//   npm run bench                         # run, write eval/bench-results.json and eval/BENCHMARK.md
//   forge logs -e development --since 3d -n 1000 | node eval/bench.js --derive-latency
//                                         # refresh eval/kvs-latency.json from real log timings
//
// Everything is deterministic: a fixed seed builds the decisions and the 200 tickets. Only the
// timings vary between runs. The decisions are invented (made-up product names, generic
// vocabulary); they are not the seed decisions and not real data.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { parseDecision, buildEngine, MATCHER_VERSION } from '../src/matcher/index.js';
import { percentile, parseLine } from '../src/check/timing.js';
import { checkIssue } from '../src/check/service.js';
import { makeStore, makeDeps } from '../test/helpers.js';
import { makeSite } from '../test/site.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SIZES = [100, 500, 1000, 5000, 10000];
export const SEED = 20261218;
export const KVS_PAGE = 50; // what listRecords() asks for per query (.limit(50)); see "KVS" in BENCHMARK.md
export const LIMITS = {
  uiSeconds: 25, // UI modules (panel, global page)
  actionSeconds: 55, // actions (the tools behind MCP / Rovo)
  rebuildSeconds: 300, // our rebuild consumer's timeoutSeconds (platform max for it: 900)
  rebuildMaxSeconds: 900,
  memoryMB: 256, // manifest.yml runtime.memoryMB (platform default 512, max 1024)
  readUnitsPerMin: 4000, // KVS reads, per installation, 10 KB units
  readUnitBytes: 10 * 1024,
  valueBytes: 240 * 1024, // largest single stored value
};

// ---------- deterministic synthetic decisions ----------
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DOMAINS = ['billing', 'invoicing', 'search', 'notifications', 'onboarding', 'reporting', 'scheduling', 'inventory',
  'messaging', 'payments', 'identity', 'logging', 'analytics', 'storage', 'imaging', 'routing', 'checkout', 'catalogue',
  'shipping', 'ticketing', 'forecasting', 'moderation', 'translation', 'recommendations', 'telemetry', 'archiving',
  'provisioning', 'monitoring', 'documents', 'calendars', 'pricing', 'refunds', 'fulfilment', 'compliance', 'audit',
  'exports', 'imports', 'dashboards', 'alerts', 'sessions', 'tenancy', 'quotas', 'webhooks', 'templates', 'workflows',
  'approvals', 'comments', 'attachments', 'permissions', 'profiles', 'feeds', 'sync', 'backups', 'metrics', 'tracing',
  'secrets', 'config', 'rollouts', 'experiments', 'localisation', 'accessibility', 'receipts', 'loyalty', 'coupons',
  'returns', 'warehousing', 'dispatch', 'pairing', 'streaming', 'uploads', 'thumbnails', 'transcoding', 'indexing',
  'ranking', 'tagging', 'mentions', 'reminders', 'digests', 'surveys', 'billing-portal', 'partner-api'];
const ASPECTS = ['pipeline', 'service', 'layer', 'gateway', 'store', 'queue', 'cache', 'engine', 'portal', 'sync', 'scheduler', 'registry'];
const REASONS = ['too slow in our tests', 'licence cost at our volume', 'no team experience', 'weak ecosystem support', 'operational overhead',
  'failed the security review', 'data residency concerns', 'poor tooling for local development', 'unpredictable pricing',
  'immature client libraries', 'migration cost outweighed the gain', 'did not meet the latency target'];
const MUST_NOT = ['store raw payloads for longer than 30 days', 'call external services synchronously from the request path',
  'share credentials between tenants', 'log customer identifiers', 'block the main thread for batch work',
  'depend on a single availability zone', 'write directly to the shared database', 'send unencrypted traffic between services'];
const OWNERS = ['Avery K.', 'Mira S.', 'Tomas L.', 'Ines R.', 'Noor A.', 'Kofi B.', 'Lena W.', 'Dario P.', 'Yuki M.', 'Sana H.',
  'Owen T.', 'Petra V.', 'Ravi G.', 'Elif D.', 'Marcus J.', 'Zoe F.', 'Hugo C.', 'Amara N.', 'Jonas E.', 'Lucia Q.'];
const TICKET_NOUNS = ['export button', 'settings page', 'error banner', 'retry option', 'audit trail', 'status badge', 'filter panel',
  'bulk action', 'empty state', 'help link', 'sort order', 'date picker', 'progress bar', 'confirmation step', 'summary card'];

// ~600 made-up product names from syllables, picked with a Zipf-like skew so a few are reused a lot.
function productPool(rand) {
  const a = ['Vex', 'Qua', 'Lum', 'Nor', 'Tri', 'Kel', 'Dra', 'Pol', 'Zen', 'Mar', 'Oru', 'Bri', 'Fal', 'Gor', 'Hel', 'Jun', 'Syl', 'Wex', 'Yar', 'Cor'];
  const b = ['ora', 'ix', 'ent', 'alo', 'ium', 'ado', 'yne', 'ula', 'ect', 'ova', 'ido', 'aro', 'esk', 'oby', 'ani'];
  const c = ['DB', 'Hub', 'Flow', 'Cloud', 'Kit', 'Base', 'Sync', 'Grid', 'Mesh', 'Stack'];
  const names = new Set();
  while (names.size < 600) names.add(`${a[Math.floor(rand() * a.length)]}${b[Math.floor(rand() * b.length)]}${rand() < 0.5 ? c[Math.floor(rand() * c.length)] : ''}`);
  return [...names];
}

export function generate(count, seed = SEED) {
  const rand = rng(seed);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const pool = productPool(rand);
  const zipf = () => pool[Math.min(pool.length - 1, Math.floor(Math.pow(rand(), 2.2) * pool.length))];
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const decisions = [];
  const meta = [];
  for (let i = 1; i <= count; i++) {
    const domain = pick(DOMAINS);
    const aspect = pick(ASPECTS);
    const chosen = zipf();
    const rejected = new Set();
    const nRej = 1 + Math.floor(rand() * 3);
    while (rejected.size < nRej) { const p = zipf(); if (p !== chosen) rejected.add(p); }
    const roll = rand();
    const status = roll < 0.82 ? 'ACTIVE' : roll < 0.9 ? 'SUPERSEDED' : roll < 0.96 ? 'UNDER_REVIEW' : 'ARCHIVED';
    const nCon = Math.floor(rand() * 3);
    const lines = [
      `Title: DEC-${i}: ${cap(domain)} ${aspect} choice`,
      `Status: ${status}`,
      ...(status !== 'SUPERSEDED' && i > 10 && rand() < 0.08 ? [`Supersedes: DEC-${1 + Math.floor(rand() * (i - 1))}`] : []),
      `Owner: ${pick(OWNERS)}`,
      `Date: 2026-${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`,
      `Component: ${cap(domain)} platform`,
      `Scope: ${domain} ${aspect} workloads`,
      ...(rand() < 0.3 ? [`Excludes: ${pick(DOMAINS)}, ${pick(DOMAINS)}`] : []),
      `Aliases: ${domain}, ${aspect}, ${domain} ${aspect}`,
      `Chosen: ${chosen}`,
      'Rejected options:',
      ...[...rejected].map((r) => `- ${r} (${pick(REASONS)})`),
      ...(nCon ? ['Constraints:'] : []),
      ...Array.from({ length: nCon }, () => `- Must not ${pick(MUST_NOT)}`),
      `Context: The ${domain} ${aspect} needed a dependable choice. ${chosen} met the targets in a short trial; ${[...rejected][0]} did not (${pick(REASONS)}).`,
    ];
    const parsed = parseDecision(lines.join('\n'), { url: `https://synthetic.invalid/wiki/pages/${i}` });
    if (!parsed.ok) throw new Error(`synthetic decision ${i} did not parse: ${parsed.reason}`);
    decisions.push(parsed.decision);
    meta.push({ domain, aspect, chosen, rejected: [...rejected] });
  }
  return { decisions, meta };
}

// 200 tickets, the same for every size. The first 100 are about the first 100 decisions (which exist
// at every size), so the rules fire; the other 100 are unrelated work that still shares vocabulary.
export function tickets(meta, seed = SEED + 1) {
  const rand = rng(seed);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const out = [];
  for (let i = 0; i < 100; i++) {
    const m = meta[i];
    const form = i % 3;
    out.push(form === 0 ? `Switch the ${m.domain} ${m.aspect} to ${m.rejected[0]}`
      : form === 1 ? `Replace ${m.chosen} in the ${m.domain} ${m.aspect}`
        : `Add a dashboard for ${m.domain} ${m.aspect} metrics`);
  }
  for (let i = 0; i < 100; i++) {
    out.push(i % 2 ? `Add a ${pick(TICKET_NOUNS)} to the ${pick(DOMAINS)} screen`
      : `Fix the ${pick(TICKET_NOUNS)} in the ${pick(DOMAINS)} export`);
  }
  return out;
}

// ---------- measurement ----------
const ms = (fn) => { const t = performance.now(); const r = fn(); return [performance.now() - t, r]; };
const stat = (xs) => ({ p50: percentile(xs, 50), p95: percentile(xs, 95), p99: percentile(xs, 99) });
const mb = (bytes) => bytes / 1024 / 1024;
const gc = () => { if (global.gc) { global.gc(); global.gc(); } };

function storedRecord(d, i) { // the shape index-store writes per decision page
  return {
    pageId: String(1000 + i), title: `${d.id}: ${d.title}`, lastIndexedVersion: 1, indexedAt: '2026-12-18T00:00:00.000Z',
    url: `https://example.atlassian.net/wiki/spaces/VOX/pages/${1000 + i}/${d.id}`, status: 'ok', error: null, decision: d,
  };
}

function measureSize(n, all, queries, kvs) {
  const slice = all.decisions.slice(0, n);
  const records = slice.map(storedRecord);
  const json = JSON.stringify(records);
  const bytes = Buffer.byteLength(json);
  const recBytes = records.map((r) => Buffer.byteLength(JSON.stringify(r)));
  const pageBytes = [];
  for (let i = 0; i < records.length; i += KVS_PAGE) pageBytes.push(recBytes.slice(i, i + KVS_PAGE).reduce((a, b) => a + b, 0));
  const pages = pageBytes.length;
  const readUnits = pageBytes.reduce((a, b) => a + Math.ceil(b / LIMITS.readUnitBytes), 0);

  // Retained heap: the loaded records plus the built engine, as one request would hold them.
  gc();
  const h0 = process.memoryUsage().heapUsed;
  const loaded = JSON.parse(json).map((r) => r.decision);
  gc();
  const h1 = process.memoryUsage().heapUsed;
  let engine = buildEngine(loaded);
  gc();
  const h2 = process.memoryUsage().heapUsed;

  const builds = [];
  for (let i = 0; i < 3; i++) builds.push(ms(() => buildEngine(loaded))[0]);
  engine = buildEngine(loaded);

  const timed = (fn) => {
    for (const q of queries) fn(q); // warm-up pass, untimed
    const xs = [];
    for (let pass = 0; pass < 3; pass++) for (const q of queries) xs.push(ms(() => fn(q))[0]);
    return stat(xs);
  };
  const check = timed((t) => engine.checkChange(t));
  const searchQs = queries.map((t) => t.split(/\s+/).slice(0, 5).join(' '));
  const sq = [...searchQs];
  const search = (() => {
    for (const q of sq) engine.searchDecisions(q, 3);
    const xs = [];
    for (let pass = 0; pass < 3; pass++) for (const q of sq) xs.push(ms(() => engine.searchDecisions(q, 3))[0]);
    return stat(xs);
  })();
  const buildMs = percentile(builds, 50);

  const coldP50 = pages * kvs.perCallMsP50 / 1000;
  const coldP95 = pages * kvs.perCallMsP95 / 1000;
  return {
    n, serializedBytes: bytes, avgRecordBytes: Math.round(bytes / n), maxRecordBytes: Math.max(...recBytes),
    pages, readUnits, maxColdLoadsPerMin: +(LIMITS.readUnitsPerMin / readUnits).toFixed(1),
    buildMs, check, search,
    heapRecordsMB: mb(h1 - h0), heapEngineMB: mb(h2 - h1), heapTotalMB: mb(h2 - h0),
    coldLoadP50S: coldP50, coldLoadP95S: coldP95,
    requestP95S: coldP95 + (buildMs + check.p95) / 1000, // load + build + check, as the product does per check today
  };
}

// First growth step at which a figure passes a limit, linearly extrapolated from the largest size measured.
const linearBreak = (perItem, limit) => Math.floor(limit / perItem);

export async function run() {
  const kvs = JSON.parse(readFileSync(path.join(here, 'kvs-latency.json'), 'utf8'));
  const all = generate(Math.max(...SIZES));
  const qs = tickets(all.meta);
  const rows = SIZES.map((n) => measureSize(n, all, qs, kvs));
  const big = rows[rows.length - 1];
  const perDecisionHeapMB = big.heapTotalMB / big.n;
  const perPageS = kvs.perCallMsP50 / 1000;
  // Rebuild / reconcile: one sequential KVS read per page even when the page is unchanged (the version
  // check), plus 2 Confluence reads and 2 writes for a page that changed.
  const confluenceMs = kvs.confluenceCallMs;
  const reconcilePerPageS = kvs.perCallMsP50 / 1000;
  const firstBuildPerPageS = (2 * confluenceMs + 3 * kvs.perCallMsP50) / 1000;
  const breaks = {
    memoryDecisions: linearBreak(perDecisionHeapMB, LIMITS.memoryMB - 80), // 80 MB assumed runtime baseline
    memoryDecisionsDefault: linearBreak(perDecisionHeapMB, 512 - 80),
    coldLoadUiDecisions: linearBreak(perPageS / KVS_PAGE, LIMITS.uiSeconds),
    coldLoadUiTwoLoads: Math.floor(linearBreak(perPageS / KVS_PAGE, LIMITS.uiSeconds) / 2),
    coldLoadActionDecisions: linearBreak(perPageS / KVS_PAGE, LIMITS.actionSeconds),
    readQuotaDecisions: Math.floor(LIMITS.readUnitsPerMin / (big.readUnits / big.n)), // one load uses a whole minute's quota
    reconcileDecisions: linearBreak(reconcilePerPageS, LIMITS.rebuildSeconds),
    reconcileMaxDecisions: linearBreak(reconcilePerPageS, LIMITS.rebuildMaxSeconds),
    firstBuildDecisions: linearBreak(firstBuildPerPageS, LIMITS.rebuildSeconds),
  };
  const after = await runAfter(all, kvs);
  return {
    generatedAt: new Date().toISOString().slice(0, 10), after, node: process.version, platform: `${process.platform}/${process.arch}`,
    matcherVersion: MATCHER_VERSION, seed: SEED, tickets: qs.length, kvs, rows, breaks, limits: LIMITS, kvsPage: KVS_PAGE,
  };
}

// ---------- after the fixes: warm-check cost and rebuild capacity ----------
export const AFTER_SIZES = [1000, 5000, 10000];

// KVS calls are counted by running the real checkIssue against a counting store; milliseconds are those
// calls at the per-call latency (estimated, as above) plus the measured compute. The "before" counts are
// the old flow, which read every record page and the generation on every check.
function warmChecks(all, kvs) {
  return AFTER_SIZES.map((n) => {
    const records = all.decisions.slice(0, n).map(storedRecord);
    const pages = Math.ceil(n / KVS_PAGE);
    const store = makeStore(records);
    const deps = (issueId) => {
      const d = makeDeps(store, { text: `Add a dashboard for ${all.meta[0].domain} metrics ${issueId}` });
      d.ensureIndexed = async () => { await store.kv.get('meta:rebuild'); };
      d.writeAudit = async () => { store.calls.set++; };
      return d;
    };
    const warm = deps('w'); // one deps object = one warm container: its engine is kept between checks
    const run = async (d, issueId) => {
      store.calls = { get: 0, set: 0 }; store.recordReads = 0;
      const t = performance.now();
      const r = await checkIssue(d, { issueId, issueKey: `X-${issueId}` });
      const compute = performance.now() - t;
      const calls = store.calls.get + store.calls.set + store.recordReads * pages; // a record load is `pages` queries
      return { cached: r.cached, calls, kvsReads: store.recordReads, ms: calls * kvs.perCallMsP50 + compute, compute };
    };
    return (async () => {
      const cold = await run(warm, 'a');        // first miss in a container: loads the index
      const warmMiss = await run(warm, 'b');    // another ticket, same container and generation
      const hit = await run(deps('w'), 'b');    // same ticket again, even in a cold container (new deps, nothing held)
      return { n, pages, cold, warmMiss, hit, beforeHitCalls: pages + 2, beforeMissCalls: pages + 5 };
    })();
  });
}

// The real batch code against an in-memory Confluence, priced with the measured latencies: a search page
// costs one Confluence call, a changed page two Confluence calls and three KVS calls, a checkpoint one KVS
// round trip (its parallel writes are charged once). Queue delay between invocations is not counted.
function rebuildCapacity(kvs) {
  const costs = { search: kvs.confluenceCallMs, page: 2 * kvs.confluenceCallMs + 3 * kvs.perCallMsP50, kv: kvs.perCallMsP50 };
  const budgetMs = 0.6 * LIMITS.rebuildSeconds * 1000;
  return AFTER_SIZES.map((n) => {
    const site = makeSite({ pages: n, budgetMs, costs });
    const summarise = async (edit) => {
      site.resetCounters(); edit?.();
      const outs = await site.drain();
      return {
        invocations: outs.length, seconds: outs.reduce((a, o) => a + o.ms, 0) / 1000,
        longestSeconds: Math.max(...outs.map((o) => o.ms)) / 1000, bodies: site.totalFetches,
      };
    };
    return (async () => ({
      n,
      firstBuild: await summarise(),
      unchanged: await summarise(),
      oneEdit: await summarise(() => { site.confluence.get(String(Math.ceil(n / 2))).version = 2; }),
    }))();
  });
}

export async function runAfter(all, kvs) {
  const warm = await Promise.all(warmChecks(all, kvs));
  const rebuild = await Promise.all(rebuildCapacity(kvs));
  const entryBytes = Buffer.byteLength('"1234567890":{"v":123,"s":"malformed","r":1},');
  return {
    warm, rebuild, entryBytes,
    maxPagesInVersionMap: Math.floor((SHARDS_FOR_DOC * LIMITS.valueBytes) / entryBytes),
  };
}
const SHARDS_FOR_DOC = 32;

// ---------- rendering (also used by test/claims.test.js to keep BENCHMARK.md and benchmark.json in step) ----------
const f1 = (x) => (x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : String(Math.round(x)));
const comma = (n) => n.toLocaleString('en-US');

// The figures the README quotes. One source for both documents.
export function headline(r) {
  const big = r.rows[r.rows.length - 1];
  return {
    decisions: comma(big.n),
    buildMs: `${f1(big.buildMs)} ms`,
    checkP95: `${f1(big.check.p95)} ms`,
    heapMB: `${Math.round(big.heapTotalMB)} MB`,
    roundTrips: String(big.pages),
    coldLoadP50: `${Math.round(big.coldLoadP50S)} s`,
    breakColdLoadUi: comma(r.breaks.coldLoadUiDecisions),
    breakMemory: comma(r.breaks.memoryDecisions),
    breakReconcile: comma(r.breaks.reconcileDecisions),
    hitCalls: String(r.after.warm[2].hit.calls),
    beforeHitCalls: comma(r.after.warm[2].beforeHitCalls),
    warmMissCalls: String(r.after.warm[2].warmMiss.calls),
    hitSeconds: `${f1(r.after.warm[2].hit.ms / 1000)} s`,
    firstBuildHours: `${(r.after.rebuild[2].firstBuild.seconds / 3600).toFixed(1)} hours`,
    firstBuildInvocations: String(r.after.rebuild[2].firstBuild.invocations),
    unchangedSeconds: `${Math.round(r.after.rebuild[2].unchanged.seconds)} s`,
    unchangedBodies: String(r.after.rebuild[2].unchanged.bodies),
    editBodies: String(r.after.rebuild[2].oneEdit.bodies),
  };
}


function renderAfter(r) {
  const a = r.after;
  const w = a.warm.map((x) => `| ${comma(x.n)} | ${x.hit.calls} (${f1(x.hit.ms / 1000)} s) | ${x.warmMiss.calls} (${f1(x.warmMiss.ms / 1000)} s) | ${comma(x.cold.calls)} (${f1(x.cold.ms / 1000)} s) | ${comma(x.beforeHitCalls)} (${f1(x.beforeHitCalls * r.kvs.perCallMsP50 / 1000)} s) |`).join('\n');
  const b = a.rebuild.map((x) => `| ${comma(x.n)} | ${x.firstBuild.invocations} | ${f1(x.firstBuild.seconds / 60)} min | ${f1(x.firstBuild.longestSeconds)} s | ${comma(x.firstBuild.bodies)} | ${x.unchanged.invocations} | ${f1(x.unchanged.seconds)} s | ${x.unchanged.bodies} | ${x.oneEdit.bodies} |`).join('\n');
  const big = a.warm[a.warm.length - 1];
  const bigB = a.rebuild[a.rebuild.length - 1];
  return `## After: what changed and why

Two changes, no change to the matcher or to what a receipt says:

1. **The check no longer reads every record.** One key, \`meta:index\` (\`{ gen, sample }\`), holds what a check needs. A receipt cache hit reads that key and the cache entry, and nothing else. On a miss, the built engine is kept in module scope and rebuilt only when \`meta:index\` changes or the container starts cold. *Why:* the load was the main break point and it was paid on every check.
2. **The rebuild is resumable and incremental.** Each invocation works for up to ${Math.round(0.6 * r.limits.rebuildSeconds)} s (60% of the ${r.limits.rebuildSeconds} s timeout), saves a cursor and queues a continuation. A sharded version map lets it skip an unchanged page without fetching its body. Pages missing from a completed run are removed only at the end, and \`finishedAt\` is written only by the last batch; until then the footer says "Indexing: N of M". *Why:* a run was one invocation, so it could not finish a large site, and every run re-read every page.

### Warm-check cost: KVS calls (estimated time at ${Math.round(r.kvs.perCallMsP50)} ms per call)

Counted by running the real \`checkIssue\` against a counting store; the time is calls × the per-call latency above plus measured compute (under ${f1(Math.max(...a.warm.map((x) => x.warmMiss.compute)))} ms). Evidence is still permission-checked per viewer, which is a Confluence call and not a KVS call, and the panel adds two footer reads.

| decisions | cache hit | miss, engine already held | first miss in a container, or after an index change | before: any check (hit or miss) |
|---|---|---|---|---|
${w}

A hit is ${big.hit.calls} calls at every size (${f1(big.hit.ms / 1000)} s estimated), even in a container that has just started. A miss with the engine held is ${big.warmMiss.calls} calls: the state, the cache entry, the rebuild meta, the cache write and the audit write. **The cold load did not go away**: the first check in a container, and the first after the index changes (any page edit bumps \`meta:index\`), still reads every record, which is the "before" figure for loading alone (${comma(big.cold.calls - big.warmMiss.calls)} calls at ${comma(big.n)} decisions).

### Rebuild capacity

The real batch code, run against an in-memory Confluence and priced with the measured latencies (a search page ${Math.round(r.kvs.confluenceCallMs)} ms; a changed page two Confluence reads and three KVS calls; a checkpoint one KVS round trip). Queue delay between invocations is not counted. Before, a run was one ${r.limits.rebuildSeconds} s invocation: it stalled at about ${comma(r.breaks.reconcileDecisions)} pages (${comma(r.breaks.firstBuildDecisions)} on a first build).

| pages | first build: invocations | first build: total | longest invocation | first build: bodies fetched | unchanged run: invocations | unchanged run: total | unchanged: bodies | one page edited: bodies fetched |
|---|---|---|---|---|---|---|---|---|
${b}

## Where it breaks now

1. **The cold load, unchanged: about ${comma(r.breaks.coldLoadUiDecisions)} decisions** (${r.limits.uiSeconds} s UI limit). It now happens once per container and once per index change, not once per check, so it is rare but it is still one request that fails: at ${comma(big.n)} decisions the unlucky first check after an edit needs about ${f1(big.cold.ms / 1000)} s. *Not fixed. Fix:* a pre-built serialized index stored in chunks, loaded in parallel, or an engine rebuilt by the indexer instead of by a check.
2. **The KVS read quota** now matters only for cold loads: ${comma(r.rows[r.rows.length - 1].readUnits)} read units per load at ${comma(r.rows[r.rows.length - 1].n)} decisions against ${comma(r.limits.readUnitsPerMin)} a minute. Several containers cold-starting together, or a burst of page edits, can still exhaust it. *Not fixed.*
3. **Rebuild: no size limit from the invocation timeout any more.** The cost is wall-clock: a first build of ${comma(bigB.n)} pages takes about ${f1(bigB.firstBuild.seconds / 3600)} hours across ${bigB.firstBuild.invocations} invocations, and an unchanged run about ${Math.round(bigB.unchanged.seconds)} s. Each batch reads the 32 version-map shards once and writes back the ones it changed.
4. **The version map** is ${a.entryBytes} bytes per page in the worst case, in 32 shards of at most ${comma(r.limits.valueBytes)} bytes: it holds about ${comma(a.maxPagesInVersionMap)} pages before a shard passes the 240 KiB value limit. *Fix when needed:* more shards.
5. **Memory** (${r.limits.memoryMB} MB) is unchanged: about ${comma(r.breaks.memoryDecisions)} decisions. The engine now stays resident between invocations, so that heap is held for the container's life.
6. **Two limits still undocumented:** the Jira status function and the MCP tool runtime. A continuation that fails is not retried until the run has gone quiet for 10 minutes and the hourly reconcile resumes it.
`;
}

export function render(r) {
  const h = headline(r);
  const t1 = r.rows.map((x) => `| ${comma(x.n)} | ${f1(x.buildMs)} | ${f1(x.check.p50)} / ${f1(x.check.p95)} / ${f1(x.check.p99)} | ${f1(x.search.p50)} / ${f1(x.search.p95)} / ${f1(x.search.p99)} | ${f1(x.heapTotalMB)} | ${comma(x.serializedBytes)} |`).join('\n');
  const t2 = r.rows.map((x) => `| ${comma(x.n)} | ${x.pages} | ${comma(x.readUnits)} | ${x.maxColdLoadsPerMin} | ${f1(x.coldLoadP50S)} | ${f1(x.coldLoadP95S)} | ${f1(x.requestP95S)} |`).join('\n');
  return `# Scale benchmark

Generated by \`npm run bench\` on ${r.generatedAt} (Node ${r.node}, ${r.platform}, matcher ${r.matcherVersion}). Raw figures: \`eval/bench-results.json\`.

**The decisions in this benchmark are synthetic.** They are generated from a fixed seed (${r.seed}) out of invented product names
and generic vocabulary, and they are not the seed decisions in \`seed/decisions\` and not real data. The ${r.tickets} tickets
are synthetic too, and the same for every size: 100 are about the first 100 decisions (so rules fire), 100 are unrelated work.
Synthetic text shows how cost grows with the number of decisions. It says nothing about match quality; that is what \`eval/\` is for.

## Engine, measured here (pure matcher, no network)

| decisions | index build (ms, median of 3) | check_change p50 / p95 / p99 (ms) | search_decisions p50 / p95 / p99 (ms) | heap after build (MB) | serialized index (bytes) |
|---|---|---|---|---|---|
${t1}

- Latencies are over ${r.tickets} tickets × 3 timed passes after one untimed warm-up pass. Search uses the first five words of each ticket.
- **Heap** is retained heap after a forced collection: the parsed decisions plus the built engine. It excludes the runtime itself.
- **Serialized index** is the JSON of the stored records (the shape written to KVS, one per decision page). Average per decision at ${comma(r.rows[r.rows.length - 1].n)}: ${comma(r.rows[r.rows.length - 1].avgRecordBytes)} bytes; the largest single record is ${comma(r.rows[r.rows.length - 1].maxRecordBytes)} bytes.

## Before: loading the index on every check (estimated)

The app keeps no built index. On every check it reads all decision records from KVS (${r.kvsPage} per query: that is the \`limit(50)\` in \`listRecords\`),
then builds the engine, then checks. These figures are **estimated from the app's own \`dg.check\` log timings**, not measured at scale.

| decisions | round trips | KVS read units (10 KB) | index loads per minute before the read quota | est. index load p50 (s) | est. index load p95 (s) | est. one request: load + build + check p95 (s) |
|---|---|---|---|---|---|---|
${t2}

**Per-call latency used: ${Math.round(r.kvs.perCallMsP50)} ms (p50) and ${Math.round(r.kvs.perCallMsP95)} ms (p95) per KVS call.** Source: ${r.kvs.source}
Derived on ${r.kvs.derivedAt} from ${r.kvs.samples} log lines (${r.kvs.environment}). ${r.kvs.caveat}

## Limits these are compared against

All from Atlassian's Forge documentation. The pages were read on ${r.kvs.limitsReadOn}.

| Limit | Value | Source |
|---|---|---|
| UI module runtime (panel, global page) | ${r.limits.uiSeconds} s | [Invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/) |
| Action runtime (our MCP and Rovo tools are action modules; MCP is not named on that page) | ${r.limits.actionSeconds} s | [Invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/) |
| Async consumer / scheduled trigger runtime | 55 s default, 900 s max (ours: ${r.limits.rebuildSeconds} s) | [Invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/) |
| Function memory | 512 MB default, 1,024 MB max (ours: ${r.limits.memoryMB} MB) | [Invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/) |
| KVS reads per installation | ${comma(r.limits.readUnitsPerMin)} requests of 10 KB per minute (sizes round up to 10 KB) | [KVS and Custom Entity Store limits](https://developer.atlassian.com/platform/forge/limits-kvs-ce/) |
| KVS single value | 240 KiB | [KVS and Custom Entity Store limits](https://developer.atlassian.com/platform/forge/limits-kvs-ce/) |
| KVS query page size | **Not stated on that page.** ${r.kvsPage} is our own \`limit(50)\`; the platform maximum is unverified. | n/a |
| Jira status (\`dynamicProperties\`) function runtime | Not stated in the limits pages | n/a |

## Where it broke (before the fixes)

Break points below use the figures above and assume linear growth. They are estimates, not measurements at scale.

1. **Loading the index on every check: about ${comma(r.breaks.coldLoadUiDecisions)} decisions** (UI modules, ${r.limits.uiSeconds} s). The load is ${r.kvsPage} records per round trip at ~${Math.round(r.kvs.perCallMsP50)} ms,
   so ${comma(r.rows[r.rows.length - 1].n)} decisions need ${r.rows[r.rows.length - 1].pages} sequential round trips, about ${Math.round(r.rows[r.rows.length - 1].coldLoadP50S)} s, before any matching.
   A panel that shows a receipt loads twice, so it breaks at about ${comma(r.breaks.coldLoadUiTwoLoads)}. Actions (${r.limits.actionSeconds} s) last to about ${comma(r.breaks.coldLoadActionDecisions)}. Since the cache key includes sample/real mode, the records are read on **every** check, cache hit or not, and a panel view that shows a receipt reads them a second time for the permission check. So this cost is not "cold only".
   *Fix:* keep the built engine in module scope across warm invocations, keyed by index generation (\`meta:gen\`), and read the generation alone to decide whether to reload; a cold start still pays once. Longer term, store a pre-built serialized index in chunks under the 240 KiB value limit.
2. **Memory (${r.limits.memoryMB} MB as configured): about ${comma(r.breaks.memoryDecisions)} decisions.** Heap grows about ${(r.rows[r.rows.length - 1].heapTotalMB / r.rows[r.rows.length - 1].n * 1024).toFixed(1)} KB per decision (records plus engine), and the runtime needs headroom (assumed 80 MB). At ${comma(r.rows[r.rows.length - 1].n)} decisions heap is ${Math.round(r.rows[r.rows.length - 1].heapTotalMB)} MB. The ${r.limits.memoryMB} MB we configure is reached at about ${comma(r.breaks.memoryDecisions)} decisions (the 512 MB platform default would be about ${comma(r.breaks.memoryDecisionsDefault)}). Memory is a later limit than time (1) and the read quota (3).
   *Fix:* raise \`memoryMB\` (max 1,024), or avoid holding records and the engine together by loading only the postings.
3. **KVS read quota: about ${comma(r.breaks.readQuotaDecisions)} decisions would use a whole minute's quota in a single load.** At ${comma(r.rows[r.rows.length - 1].n)} decisions one load is ${comma(r.rows[r.rows.length - 1].readUnits)} read units, so a site gets only ${r.rows[r.rows.length - 1].maxColdLoadsPerMin} loads a minute before throttling (the quota is per installation, shared by every user and tool). Because every check loads, that is ${r.rows[2].maxColdLoadsPerMin} checks a minute at ${comma(r.rows[2].n)} decisions.
   *Fix:* the same module-scope cache, so loads happen once per generation and not once per check.
4. **Rebuild and hourly reconcile: about ${comma(r.breaks.reconcileDecisions)} decisions** at the ${r.limits.rebuildSeconds} s we configure (${comma(r.breaks.reconcileMaxDecisions)} at the ${r.limits.rebuildMaxSeconds} s platform maximum). The rebuild walks pages one at a time and reads each stored record to compare versions, even when nothing changed (~${Math.round(r.kvs.perCallMsP50)} ms each). A first build is slower still (two Confluence reads and three KVS calls per page, ${comma(r.breaks.firstBuildDecisions)} decisions in ${r.limits.rebuildSeconds} s). The work is idempotent, but every run starts from the first page and re-reads the pages it already indexed, so progress stalls at about the figure above instead of finishing.
   *Fix:* batch the version reads, index pages in parallel with a cap, and apply page events as incremental updates instead of re-walking everything.
5. **The matcher itself is not the limit.** Building the engine takes ${f1(r.rows[r.rows.length - 1].buildMs)} ms and a check ${f1(r.rows[r.rows.length - 1].check.p95)} ms (p95) at ${comma(r.rows[r.rows.length - 1].n)} decisions. A single stored record is at most ${comma(r.rows[r.rows.length - 1].maxRecordBytes)} bytes, far below the 240 KiB value limit.

Items 1 and 4 were then fixed (see After). Items 2 and 3 are unchanged and still documented, not fixed.

${renderAfter(r)}
## Reproduce

\`\`\`
npm run bench    # rewrites this file and eval/bench-results.json (timings differ run to run)
\`\`\`

The per-call KVS latency lives in \`eval/kvs-latency.json\`. Refresh it from fresh logs with
\`forge logs -e <env> --since 3d -n 1000 | node eval/bench.js --derive-latency\`.
`;
}

// ---------- deriving the KVS latency from real log lines ----------
// mcp_search (cache miss) makes 2 sequential KVS calls (read all records, read the rebuild meta);
// mcp_check (miss) makes 4 (the same two, the audit write, the audit read). No other call overlaps them,
// so storage_ms / calls is the mean cost of one KVS call. Panel and lozenge paths overlap calls, so they are not used.
// The Confluence figure is api_ms of mcp_check, which is exactly one page read as the user.
export function deriveLatency(text, now = new Date().toISOString().slice(0, 10)) {
  const lines = text.split('\n').map(parseLine).filter(Boolean);
  const per = [];
  const conf = [];
  for (const l of lines) {
    if (l.cache !== 'miss' || !l.ok) continue;
    if (l.surface === 'mcp_search') per.push(l.storage_ms / 2);
    if (l.surface === 'mcp_check') { per.push(l.storage_ms / 4); if (l.api_ms > 0) conf.push(l.api_ms); }
  }
  if (!per.length) throw new Error('no mcp_check / mcp_search miss lines in the input');
  return {
    source: 'estimated from the app\'s own `dg.check` log timings (storage_ms of cache-miss MCP calls divided by their number of KVS calls)',
    environment: 'the development install, the only one with MCP traffic; production has panel and lozenge lines only, whose overlapping calls cannot be divided cleanly',
    caveat: 'The installs hold 15 records, so a 50-record page (about 40 to 50 KB) may take longer per call than these small reads. Treat the cold-load figures as a lower bound.',
    samples: per.length, derivedAt: now, limitsReadOn: '2026-12-18',
    perCallMsP50: +percentile(per, 50).toFixed(1), perCallMsP95: +percentile(per, 95).toFixed(1),
    confluenceCallMs: conf.length ? +percentile(conf, 50).toFixed(1) : 140,
  };
}

// ---------- main ----------
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  if (process.argv.includes('--derive-latency')) {
    const d = deriveLatency(readFileSync(0, 'utf8'));
    writeFileSync(path.join(here, 'kvs-latency.json'), `${JSON.stringify(d, null, 2)}\n`);
    console.log(`wrote eval/kvs-latency.json: ${d.perCallMsP50} ms p50, ${d.perCallMsP95} ms p95 per KVS call from ${d.samples} samples`);
  } else {
    if (!global.gc) console.error('Run through "npm run bench" (node --expose-gc) for accurate heap figures.');
    const r = await run();
    writeFileSync(path.join(here, 'bench-results.json'), `${JSON.stringify(r, null, 2)}\n`);
    writeFileSync(path.join(here, 'BENCHMARK.md'), render(r));
    console.log(render(r).split('## Limits')[0]);
  }
}
