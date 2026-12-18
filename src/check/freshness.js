// "Decisions last synced N min ago", or the failure if the last sync failed. Pure.
// sync: { ok, at, lastOkAt, error } as written by recordSync() in the indexer, or undefined.

const ago = (ms) => {
  const min = Math.max(0, Math.floor(ms / 60000));
  if (min < 1) return 'less than 1 min ago';
  if (min < 120) return `${min} min ago`;
  return min < 2880 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} days ago`;
};

export function recordSyncValue(prev, ok, error, at) {
  return { ok, at, lastOkAt: ok ? at : prev?.lastOkAt || null, error: ok ? null : String(error || 'unknown error').slice(0, 200) };
}

export function describeSync(sync, now = Date.now()) {
  if (!sync) return 'Decisions have not been synced yet.';
  if (sync.ok) return `Decisions last synced ${ago(now - sync.at)}`;
  const last = sync.lastOkAt ? ` Last successful sync: ${ago(now - sync.lastOkAt)}.` : '';
  return `Decisions sync failed: ${sync.error}.${last}`;
}

// Sites indexed before meta:sync existed have no sync record. Their last completed full rebuild
// (meta:rebuild.finishedAt) is the same fact, so use it. A page event alone is not a full sync.
export function syncOrBackfill(sync, rebuildMeta) {
  if (sync) return sync;
  const at = Date.parse(rebuildMeta?.finishedAt);
  return Number.isFinite(at) ? { ok: true, at, lastOkAt: at, error: null } : undefined;
}

// "12 min ago (18 Dec 2026, 04:35)" for the index page. iso: an ISO timestamp, or empty.
export function readableTime(iso, now = Date.now(), locale, timeZone) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return 'never';
  const local = new Date(at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  return `${ago(now - at)} (${local})`;
}

// While a full rebuild is running across invocations: "Indexing: 300 of 1000 pages", not "synced".
// run: meta:rebuild.run. A run that has not moved for staleMs is stalled, not in progress, so it is ignored.
export function indexingLine(run, now, staleMs) {
  if (!run || !(now - run.updatedAt < staleMs)) return null;
  return run.total ? `Indexing: ${Math.min(run.processed, run.total)} of ${run.total} pages` : `Indexing: ${run.processed} pages so far`;
}
