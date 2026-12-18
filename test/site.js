// An in-memory Confluence + KVS for the resumable rebuild, with a virtual clock. Used by the tests and
// by eval/bench.js (which prices each call from measured latencies, so "how long would it take" is
// computed from the real batch code and not guessed).
import { VersionMap } from '../src/indexer/versions.js';
import { runBatch } from '../src/indexer/rebuild.js';
import { PARSER_VERSION } from '../src/indexer/record.js';

export function makeSite({ pages = 0, budgetMs = 180_000, costs = {}, killAfterFetches = Infinity, t0 = 1_000_000 } = {}) {
  const c = { search: 0, page: 0, kv: 0, ...costs };
  const site = {
    t: t0, queue: [], fetches: new Map(), searchCursors: [], kv: new Map(), records: new Map(), confluence: new Map(),
    totalFetches: 0, killAfterFetches,
  };
  for (let i = 1; i <= pages; i++) site.confluence.set(String(i), { version: 1, title: `DEC-${i}` });
  const ids = () => [...site.confluence.keys()].sort((a, b) => Number(a) - Number(b));
  const tick = (ms) => { site.t += ms; };
  const kvRaw = {
    get: async (k) => site.kv.get(k),
    set: async (k, v) => { site.kv.set(k, v); },
  };
  const versions = new VersionMap(kvRaw);
  const loadAll = versions.loadAll.bind(versions);
  versions.loadAll = async () => { tick(c.kv); return loadAll(); };
  site.versions = versions;
  site.deps = {
    meta: { get: async () => { tick(c.kv); return site.kv.get('meta:rebuild'); }, set: async (m) => { tick(c.kv); site.kv.set('meta:rebuild', m); } },
    claim: async (k) => { tick(c.kv); if (site.kv.has(k)) return false; site.kv.set(k, 1); return true; },
    searchPage: async (cursor) => {
      tick(c.search); site.searchCursors.push(cursor);
      const all = ids(); const at = Number(cursor || 0);
      return { pages: all.slice(at, at + 50).map((id) => ({ id, version: site.confluence.get(id).version, title: site.confluence.get(id).title })), next: at + 50 < all.length ? String(at + 50) : null, total: all.length };
    },
    versions,
    indexPage: async (p, vm) => {
      if (site.totalFetches >= site.killAfterFetches) throw new Error('killed');
      site.totalFetches++; site.fetches.set(p.id, (site.fetches.get(p.id) || 0) + 1);
      tick(c.page);
      site.records.set(p.id, { pageId: p.id, status: 'ok', lastIndexedVersion: p.version, decision: { id: p.title } });
      vm.set(p.id, { v: p.version, s: 'ok', r: 1, p: PARSER_VERSION });
      return 'ok';
    },
    listRecords: async () => [...site.records.values()],
    removePage: async (id) => { site.records.delete(id); },
    kv: {
      get: async (k) => { if (k.startsWith('seen:')) tick(0); return site.kv.get(k); },
      set: async (k, v) => { if (k.startsWith('seen:')) tick(c.kv); site.kv.set(k, v); },
    },
    refreshState: async (vm) => { tick(2 * c.kv); const g = (site.kv.get('meta:index')?.gen || 0) + 1; site.kv.set('meta:index', { gen: g, sample: !vm.hasReal() }); },
    enqueue: async (b) => { site.queue.push(b); },
    now: () => site.t,
    budgetMs,
  };
  site.budgetMs = budgetMs;
  // Run one batch (a start or resume when body is undefined) and report how long it took.
  site.step = async (body) => { const from = site.t; const out = await runBatch(site.deps, body); return { ...out, ms: site.t - from }; };
  // Start a run and keep delivering continuations until the run finishes.
  site.drain = async (first = true) => {
    const outs = [];
    if (first) outs.push(await site.step(undefined));
    while (site.queue.length) outs.push(await site.step(site.queue.shift()));
    return outs;
  };
  site.resetCounters = () => { site.fetches = new Map(); site.totalFetches = 0; site.searchCursors = []; };
  return site;
}
