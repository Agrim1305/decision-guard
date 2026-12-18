import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDecision } from '../src/matcher/index.js';
import { storageToText } from '../src/indexer/storage-text.js';
import { buildRecord, isStale, failedRecord, PARSER_VERSION as PV } from '../src/indexer/record.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
// Real body of the DEC-3 page, fetched from Confluence with body-format=storage.
const storage = readFileSync(join(here, 'fixtures/DEC-3.storage.html'), 'utf8');

test('storage round trip equals the seed file parse', () => {
  const fromStorage = parseDecision(storageToText(storage));
  const fromSeed = parseDecision(readFileSync(join(root, 'seed/decisions/DEC-03.md'), 'utf8'));
  assert.ok(fromStorage.ok, fromStorage.reason);
  assert.deepEqual(fromStorage.decision, fromSeed.decision);
  assert.equal(fromStorage.decision.rejected.length, 2);
});

test('<p> is a line, <li> is "- text", entities and inline tags are cleaned', () => {
  const t = storageToText('<p>Chosen: <strong>A &amp; B</strong></p><ul><li>X&nbsp;(why)</li></ul><p>a<br/>b</p>');
  assert.equal(t, 'Chosen: A & B\n- X (why)\na\nb');
});

const page = (over = {}) => ({
  id: '1', status: 'current', title: 'DEC-3: Primary database', version: { number: 2 },
  body: { storage: { value: storage } }, _links: { base: 'https://x/wiki', webui: '/spaces/VOX/pages/1' }, ...over,
});
const args = (p, labels = ['decision']) => ({ page: p, labels, now: 'T' });

test('buildRecord: ok, malformed, unlabelled, trashed', () => {
  const ok = buildRecord(args(page()));
  assert.equal(ok.status, 'ok');
  assert.equal(ok.decision.id, 'DEC-3');
  assert.equal(ok.url, 'https://x/wiki/spaces/VOX/pages/1');
  assert.equal(ok.lastIndexedVersion, 2);

  const bad = buildRecord(args(page({ title: 'Meeting notes', body: { storage: { value: '<p>Just some notes</p>' } } })));
  assert.equal(bad.status, 'malformed');
  assert.match(bad.error, /Title must look like/);
  assert.equal(bad.decision, undefined); // malformed pages never reach the engine

  assert.deepEqual(buildRecord(args(page(), ['other'])), { remove: true });
  assert.deepEqual(buildRecord(args(page({ status: 'trashed' }))), { remove: true });
});

test('isStale: same or older version ignored, failed retried', () => {
  assert.equal(isStale(null, 1), false);
  assert.equal(isStale({ status: 'ok', parserVersion: PV, lastIndexedVersion: 3 }, 3), true);
  assert.equal(isStale({ status: 'ok', parserVersion: PV, lastIndexedVersion: 3 }, 2), true);
  assert.equal(isStale({ status: 'malformed', parserVersion: PV, lastIndexedVersion: 3 }, 3), true);
  assert.equal(isStale({ status: 'ok', parserVersion: PV, lastIndexedVersion: 3 }, 4), false);
  assert.equal(isStale({ status: 'failed', parserVersion: PV, lastIndexedVersion: 3 }, 3), false);
});

test('failedRecord keeps the last good decision', () => {
  const prev = { pageId: '1', status: 'ok', lastIndexedVersion: 2, decision: { id: 'DEC-3' } };
  const f = failedRecord(prev, '1', 'HTTP 503', 'T');
  assert.equal(f.status, 'failed');
  assert.equal(f.decision.id, 'DEC-3');
  assert.equal(f.lastIndexedVersion, 2);
  // First-ever attempt fails: the title still comes from the hint (CQL result).
  assert.equal(failedRecord(null, '9', 'HTTP 401', 'T', 'DEC-9: X').title, 'DEC-9: X');
});

test('needsRebuild: until one full rebuild finishes, request again once the last request is stale', async () => {
  const { needsRebuild, REBUILD_RETRY_MS } = await import('../src/indexer/record.js');
  const now = 10_000_000_000_000;
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(needsRebuild(undefined, now), true);                                  // never requested (e.g. page events only)
  assert.equal(needsRebuild({ requestedAt: iso(now - 60_000) }, now), false);         // requested a minute ago
  assert.equal(needsRebuild({ requestedAt: iso(now - REBUILD_RETRY_MS - 1) }, now), true); // request lost or failed
  assert.equal(needsRebuild({ finishedAt: iso(now - 1000) }, now), false);            // a full rebuild has finished
});

// ---- real Confluence storage HTML of the demo site's "DEC-12: Mobile app framework" page ----
// Title only in Confluence's title field; list items are <li><p>..</p></li>; Context sits in the last
// item's paragraph after a line break.
const dec12 = readFileSync(join(here, 'fixtures/DEC-12.storage.html'), 'utf8');
const dec12Page = (over = {}) => ({
  id: '3834161', status: 'current', title: 'DEC-12: Mobile app framework', version: { number: 1 },
  body: { storage: { value: dec12 } }, _links: { base: 'https://x/wiki', webui: '/spaces/VOX/pages/3834161' }, ...over,
});

test('no Title: line in the body: the Confluence page title is used', () => {
  assert.equal(/title\s*:/i.test(storageToText(dec12)), false, 'fixture has no Title: line');
  const rec = buildRecord({ page: dec12Page(), labels: ['decision'], now: 'n' });
  assert.equal(rec.status, 'ok', rec.error);
  assert.equal(rec.decision.id, 'DEC-12');
  assert.equal(rec.decision.title, 'Mobile app framework');
});

test('the page title is still validated: a title that is not DEC-<n>: <title> is malformed', () => {
  const rec = buildRecord({ page: dec12Page({ title: 'Mobile app framework' }), labels: ['decision'], now: 'n' });
  assert.equal(rec.status, 'malformed');
  assert.match(rec.error, /Title must look like/);
});

test('a Title: line in the body wins over the page title', () => {
  const body = `<p>Title: DEC-3: Primary database</p>${dec12}`;
  const rec = buildRecord({ page: dec12Page({ title: 'Something else', body: { storage: { value: body } } }), labels: ['decision'], now: 'n' });
  assert.equal(rec.decision.id, 'DEC-3');
});

test('list items written as <li><p>..</p></li> keep their text, and Context after the last item is its own field', () => {
  const d = buildRecord({ page: dec12Page(), labels: ['decision'], now: 'n' }).decision;
  assert.deepEqual(d.rejected.map((r) => r.name), ['Flutter', 'Separate native apps']);
  assert.equal(d.rejected[1].reason, 'two codebases to maintain');
  assert.equal(d.context, 'We share TypeScript with the web app. One codebase keeps the team small.');
});

test('a field typed as the next bullet is read as a field, not as another rejected option', () => {
  const html = `${dec12.replace(/<\/li><\/ul>$/, '</li><li><p>Context: typed as a bullet</p></li></ul>')}`;
  assert.ok(html.includes('typed as a bullet'));
  const d = buildRecord({ page: dec12Page({ body: { storage: { value: html } } }), labels: ['decision'], now: 'n' }).decision;
  assert.equal(d.rejected.length, 2);
  assert.equal(d.context, 'typed as a bullet');
});

test('a record written by an older parser is not stale: the same page version is parsed again', async () => {
  const { PARSER_VERSION } = await import('../src/indexer/record.js');
  const rec = buildRecord({ page: dec12Page(), labels: ['decision'], now: 'n' });
  assert.equal(rec.parserVersion, PARSER_VERSION);
  assert.equal(isStale(rec, 1), true);
  assert.equal(isStale({ ...rec, parserVersion: PARSER_VERSION - 1 }, 1), false);
  assert.equal(isStale({ ...rec, parserVersion: undefined, status: 'malformed' }, 1), false, 'stored before parser versions existed');
});
