// The version map: what version of each decision page the index holds, so a rebuild can skip an
// unchanged page without fetching its body. Stored in a few shards (not one value, which would pass
// KVS's 240 KiB limit at tens of thousands of pages, and not one key per page, which costs a read each).
// It is a hint: a lost or stale entry only costs one extra fetch, never a wrong index.
//
// entry: { v: version, s: 'ok'|'malformed'|'failed', r: 1 if the page holds a real decision }
export const SHARDS = 32;
export const shardKey = (i) => `meta:vmap:${i}`;
export const shardOf = (id) => {
  const n = Number(id);
  if (Number.isInteger(n) && n >= 0) return n % SHARDS;
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % SHARDS;
};

export class VersionMap {
  constructor(kv) { this.kv = kv; this.shards = new Map(); this.dirty = new Set(); }
  async loadAll() {
    await Promise.all(Array.from({ length: SHARDS }, async (_, i) => this.shards.set(i, { ...((await this.kv.get(shardKey(i))) || {}) })));
    return this;
  }
  // A single shard, for the page-event path (no need to read all 32).
  async load(id) {
    const i = shardOf(id);
    if (!this.shards.has(i)) this.shards.set(i, { ...((await this.kv.get(shardKey(i))) || {}) });
  }
  get(id) { return this.shards.get(shardOf(id))?.[String(id)]; }
  set(id, entry) { const i = shardOf(id); (this.shards.get(i) || this.shards.set(i, {}).get(i))[String(id)] = entry; this.dirty.add(i); }
  delete(id) { const i = shardOf(id); const sh = this.shards.get(i); if (sh && String(id) in sh) { delete sh[String(id)]; this.dirty.add(i); } }
  ids() { return [...this.shards.values()].flatMap((sh) => Object.keys(sh)); }
  get size() { return this.ids().length; }
  hasReal() { return [...this.shards.values()].some((sh) => Object.values(sh).some((e) => e.r)); }
  async flush() {
    const todo = [...this.dirty]; this.dirty.clear();
    await Promise.all(todo.map((i) => this.kv.set(shardKey(i), this.shards.get(i))));
    return todo.length;
  }
}
