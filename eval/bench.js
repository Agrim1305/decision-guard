// Scale benchmark on SYNTHETIC decisions. Not part of CI.
//
//   npm run bench                         # run, write eval/benchmark.json and eval/BENCHMARK.md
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

export function run() {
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
  return {
    generatedAt: new Date().toISOString().slice(0, 10), node: process.version, platform: `${process.platform}/${process.arch}`,
    matcherVersion: MATCHER_VERSION, seed: SEED, tickets: qs.length, kvs, rows, breaks, limits: LIMITS, kvsPage: KVS_PAGE,
  };
}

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
  };
}

export function render(r) {
  const h = headline(r);
  const t1 = r.rows.map((x) => `| ${comma(x.n)} | ${f1(x.buildMs)} | ${f1(x.check.p50)} / ${f1(x.check.p95)} / ${f1(x.check.p99)} | ${f1(x.search.p50)} / ${f1(x.search.p95)} / ${f1(x.search.p99)} | ${f1(x.heapTotalMB)} | ${comma(x.serializedBytes)} |`).join('\n');
  const t2 = r.rows.map((x) => `| ${comma(x.n)} | ${x.pages} | ${comma(x.readUnits)} | ${x.maxColdLoadsPerMin} | ${f1(x.coldLoadP50S)} | ${f1(x.coldLoadP95S)} | ${f1(x.requestP95S)} |`).join('\n');
  return `# Scale benchmark

Generated by \`npm run bench\` on ${r.generatedAt} (Node ${r.node}, ${r.platform}, matcher ${r.matcherVersion}). Raw figures: \`eval/benchmark.json\`.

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

## The real bottleneck: loading the index from KVS (estimated)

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

## Where it breaks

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

Nothing above has been built. They are the fixes this benchmark points to.

## Reproduce

\`\`\`
npm run bench    # rewrites this file and eval/benchmark.json (timings differ run to run)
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
    const r = run();
    writeFileSync(path.join(here, 'benchmark.json'), `${JSON.stringify(r, null, 2)}\n`);
    writeFileSync(path.join(here, 'BENCHMARK.md'), render(r));
    console.log(render(r).split('## Limits')[0]);
  }
}
