// Fake Forge dependencies for the shared check service: in-memory KVS, a per-user page ACL.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDecision } from '../src/matcher/index.js';
import { GEN_KEY } from '../src/check/service.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const seedDecisions = () => readdirSync(join(root, 'seed/decisions')).sort()
  .map((f) => parseDecision(readFileSync(join(root, 'seed/decisions', f), 'utf8')).decision);

// A stored index record for a decision, as buildRecord would write it.
export const okRecord = (d, pageId) => ({
  pageId, title: `${d.id}: ${d.title}`, status: 'ok', lastIndexedVersion: 1,
  decision: { ...d, source: { url: `https://site/wiki/${pageId}` } },
});

// store: shared state. Users differ only by which pages they can open.
export function makeStore(records = []) {
  const m = new Map([[GEN_KEY, 1]]);
  return {
    records,
    bump: () => m.set(GEN_KEY, (m.get(GEN_KEY) || 0) + 1),
    kv: { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } },
  };
}

export function makeDeps(store, { text = '', open = () => true } = {}) {
  const audit = [];
  return {
    audit,
    kv: store.kv,
    listRecords: async () => store.records,
    fetchText: async () => text,
    canOpenPage: async (id) => open(id),
    writeAudit: async (key, receipt) => { audit.push({ key, receipt }); },
    recentAudit: async () => [],
    ensureIndexed: async () => {},
    now: () => 0,
  };
}
