// Fake Forge dependencies for the shared check service: in-memory KVS, a per-user page ACL.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDecision } from '../src/matcher/index.js';
import { INDEX_KEY, pickDecisions, makeIndexCache } from '../src/check/service.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const seedDecisions = () => readdirSync(join(root, 'seed/decisions')).sort()
  .map((f) => parseDecision(readFileSync(join(root, 'seed/decisions', f), 'utf8')).decision);

// A stored index record for a decision, as buildRecord would write it.
export const okRecord = (d, pageId) => ({
  pageId, title: `${d.id}: ${d.title}`, status: 'ok', lastIndexedVersion: 1,
  decision: { ...d, source: { url: `https://site/wiki/${pageId}` } },
});

// store: shared state. Users differ only by which pages they can open. meta:index is derived the way the
// indexer writes it: gen from bump(), sample from whether the records hold a real decision.
export function makeStore(records = []) {
  const m = new Map();
  const store = {
    records, gen: 1, calls: { get: 0, set: 0 }, recordReads: 0,
    bump: () => { store.gen += 1; },
    kv: {
      get: async (k) => { store.calls.get++; return k === INDEX_KEY ? { gen: store.gen, sample: pickDecisions(store.records).sample } : m.get(k); },
      set: async (k, v) => { store.calls.set++; m.set(k, v); },
      del: async (k) => { m.delete(k); },
    },
  };
  return store;
}

export function makeDeps(store, { text = '', open = () => true } = {}) {
  const audit = [];
  const listRecords = async () => { store.recordReads++; return store.records; };
  return {
    audit,
    kv: store.kv,
    readState: () => store.kv.get(INDEX_KEY),
    listRecords,
    index: makeIndexCache({ listRecords }),
    fetchText: async () => text,
    canOpenPage: async (id) => open(id),
    writeAudit: async (key, receipt) => { audit.push({ key, receipt }); },
    recentAudit: async () => [],
    ensureIndexed: async () => {},
    now: () => 0,
  };
}
