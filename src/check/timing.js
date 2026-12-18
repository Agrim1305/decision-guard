// One structured log line per check: total, storage and Atlassian API time, and cache hit or miss.
// No ticket text or issue key is ever logged. Storage and API ms are sums of call durations, so
// with parallel calls they can add up to more than total_ms.
import { AsyncLocalStorage } from 'node:async_hooks';

const als = new AsyncLocalStorage();
const now = () => performance.now();

// Time one call and add it to the running check, if there is one. kind: 'storage' | 'api'.
export async function timed(kind, fn) {
  const ctx = als.getStore();
  if (!ctx) return fn();
  const t = now();
  try { return await fn(); } finally { ctx[kind] += now() - t; }
}

export function setCache(hit) {
  const ctx = als.getStore();
  if (ctx) ctx.cache = hit ? 'hit' : 'miss';
}

// surface: 'panel' | 'lozenge' | 'mcp_check' | 'mcp_search'. Uncached surfaces always log 'miss'.
export async function measure(surface, fn, log = console.log) {
  const ctx = { storage: 0, api: 0, cache: 'miss' };
  const t = now();
  let ok = false;
  try {
    const out = await als.run(ctx, fn);
    ok = true;
    return out;
  } finally {
    const r = (x) => Math.round(x * 10) / 10;
    log(JSON.stringify({ ev: 'dg.check', surface, total_ms: r(now() - t), storage_ms: r(ctx.storage), api_ms: r(ctx.api), cache: ctx.cache, ok }));
  }
}

// ---- reading the lines back (scripts/log-stats.js) ----

// Finds the JSON object in a `forge logs` line, whatever prefix the log viewer adds.
export function parseLine(line) {
  const i = line.indexOf('{"ev":"dg.check"');
  if (i < 0) return null;
  try { return JSON.parse(line.slice(i, line.lastIndexOf('}') + 1)); } catch { return null; }
}

// Nearest-rank percentile of a numeric array.
export function percentile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)];
}

// Rows of { group, n, hits, total:{p50,p95}, storage:{...}, api:{...} } per surface, plus 'all'.
export function summarize(entries) {
  const groups = new Map([['all', entries]]);
  for (const e of entries) groups.set(e.surface, [...(groups.get(e.surface) || []), e]);
  const stat = (xs) => ({ p50: percentile(xs, 50), p95: percentile(xs, 95) });
  return [...groups].map(([group, es]) => ({
    group, n: es.length, hits: es.filter((e) => e.cache === 'hit').length,
    total: stat(es.map((e) => e.total_ms)), storage: stat(es.map((e) => e.storage_ms)), api: stat(es.map((e) => e.api_ms)),
  }));
}
