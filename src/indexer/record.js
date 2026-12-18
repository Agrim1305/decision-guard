// Pure indexing decisions: should we re-parse this page version, and what do we store?
// No Forge imports so it is unit-tested directly.
import { parseDecision } from '../matcher/index.js';
import { storageToText } from './storage-text.js';

export const DECISION_LABEL = 'decision';
export const pageKey = (pageId) => `page:${pageId}`;
// Bump when the way a page body is read changes, so pages stored by an older reader are parsed again
// even though their Confluence version has not changed.
export const PARSER_VERSION = 2; // 2: page title fallback, <li><p> list items


// Idempotency: pageId + version. Same or older version is ignored, unless the last attempt failed.
export function isStale(prev, version) {
  return !!prev && prev.status !== 'failed' && prev.parserVersion === PARSER_VERSION && prev.lastIndexedVersion >= version;
}

// page: Confluence v2 page JSON with body-format=storage. labels: array of label names.
// Returns { remove: true } or the record to store. Never throws.
export function buildRecord({ page, labels, now }) {
  if (page.status !== 'current' || !labels.includes(DECISION_LABEL)) return { remove: true };
  const base = {
    pageId: String(page.id),
    title: page.title,
    lastIndexedVersion: page.version.number,
    parserVersion: PARSER_VERSION,
    indexedAt: now,
    url: page._links.base + page._links.webui, // v2 page JSON carries both
  };
  try {
    // The Title: line in the body is optional: the Confluence page title is used when it is missing
    // (and is still checked against "DEC-<n>: <title>" by the parser).
    let text = storageToText(page.body?.storage?.value);
    if (!/^\s*title\s*:/im.test(text)) text = `Title: ${page.title}\n${text}`;
    const parsed = parseDecision(text, { pageId: base.pageId, url: base.url });
    return parsed.ok
      ? { ...base, status: 'ok', error: null, decision: parsed.decision }
      : { ...base, status: 'malformed', error: parsed.reason };
  } catch (e) {
    return { ...base, status: 'malformed', error: `Unreadable page: ${e.message}` };
  }
}

// Keep the last good decision visible when a refresh fails, but say that it failed.
// title: best known title (e.g. from the CQL result) so the status table never shows a blank row.
export const failedRecord = (prev, pageId, error, now, title) => ({
  ...(prev || { pageId: String(pageId), lastIndexedVersion: 0 }),
  title: title || prev?.title || `Page ${pageId}`,
  status: 'failed', error: String(error).slice(0, 300), indexedAt: now,
});

// Reconcile: page ids that are in the index but no longer found by the CQL search (deleted,
// trashed or unlabelled). Only call this after the search succeeded, never when it failed.
export const staleIds = (foundIds, records) => {
  const found = new Set(foundIds);
  return records.map((r) => r.pageId).filter((id) => !found.has(id));
};

// A full rebuild must complete at least once: page events alone leave a partial index. Re-request
// one if none has finished and the last request (or the last progress of a running one) is old
// enough to have failed or been lost.
export const REBUILD_RETRY_MS = 10 * 60 * 1000;
export const REBUILD_STALE_MS = REBUILD_RETRY_MS; // a run with no progress for this long has lost its continuation
export const needsRebuild = (meta, now) => !meta?.finishedAt
  && !(Date.parse(meta?.requestedAt) > now - REBUILD_RETRY_MS)
  && !(meta?.run?.updatedAt > now - REBUILD_STALE_MS);
