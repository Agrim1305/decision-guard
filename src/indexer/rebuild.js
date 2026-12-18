// The full-rebuild procedure with its Forge calls injected, so it is tested without Forge.
import { staleIds, needsRebuild } from './record.js';

// listPages() -> [{id, version, title}] (throws if the search fails: nothing is removed or marked done)
// indexPage(page) -> outcome string; listRecords(); removePage(id); writeMeta(meta); now()
export async function runRebuild({ listPages, indexPage, listRecords, removePage, writeMeta, now }) {
  const found = await listPages();
  const results = { ok: 0, malformed: 0, failed: 0, skipped: 0, removed: 0 };
  for (const p of found) results[await indexPage(p)]++;
  for (const id of staleIds(found.map((p) => p.id), await listRecords())) { await removePage(id); results.removed++; }
  // A search that found nothing still completed: an empty site is a finished index, not a missing one.
  await writeMeta({ finishedAt: new Date(now()).toISOString(), found: found.length, results });
  return results;
}

export const syncResult = (results) => (results.failed
  ? { ok: false, error: `${results.failed} decision page(s) could not be indexed` }
  : { ok: true, error: null });

// Queue a rebuild if none has ever completed and none was requested recently. claim(key) is an
// atomic "first caller wins" per key; the key changes every retry window, so concurrent callers in
// one window produce exactly one request, and a lost request is retried in the next window.
export const rebuildClaimKey = (now, windowMs) => `lock:rebuild:${Math.floor(now / windowMs)}`;

export async function ensureIndexedWith({ getMeta, claim, requestReindex, now, windowMs }) {
  if (!needsRebuild(await getMeta(), now())) return false;
  if (!(await claim(rebuildClaimKey(now(), windowMs)))) return false;
  await requestReindex();
  return true;
}
