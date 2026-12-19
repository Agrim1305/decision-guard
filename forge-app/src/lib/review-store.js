// Forge storage for reviews and the audit trail: key-prefix listing and the injected kv for src/check/review.js.
import { kvs, WhereConditions } from '@forge/kvs';
import { timed } from '../../../src/check/timing.js';

export const kv = { get: (k) => kvs.get(k), set: (k, v, o) => kvs.set(k, v, o), del: (k) => kvs.delete(k) };

// Every { key, value } under a prefix, paged by cursor.
async function entries(prefix) {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(50);
    if (cursor) q = q.cursor(cursor);
    const res = await timed('storage', () => q.getMany());
    out.push(...res.results);
    cursor = res.nextCursor;
  } while (cursor);
  return out;
}

export const listAudit = async () => (await entries('audit:')).map((e) => e.value);
export const listReviews = async () => (await entries('review:')).map((e) => ({ ...e.value, key: e.key }));
