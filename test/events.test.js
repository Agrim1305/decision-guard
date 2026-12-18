import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRecord, isStale } from '../src/indexer/record.js';
import { handleContentEvent } from '../src/indexer/events.js';

const here = dirname(fileURLToPath(import.meta.url));
const storage = readFileSync(join(here, 'fixtures/DEC-3.storage.html'), 'utf8');

// A tiny Confluence + index: pages with labels, and the same re-read-and-decide indexPage the app uses.
function site() {
  const s = { pages: new Map(), labels: new Map(), index: new Map(), logs: [], syncs: [] };
  s.create = (id, labels = []) => { s.pages.set(id, 1); s.labels.set(id, [...labels]); };
  // Mirrors the app: the same-version shortcut applies to page events, not to label events (relabel).
  const indexPage = async (id, eventVersion, { relabel = false } = {}) => {
    const prev = s.index.get(id);
    if (eventVersion && isStale(prev, eventVersion)) return 'skipped';
    if (!relabel && prev && isStale(prev, s.pages.get(id))) return 'skipped';
    const rec = buildRecord({
      page: { id, status: 'current', title: 'DEC-3: Primary database', version: { number: s.pages.get(id) }, body: { storage: { value: storage } }, _links: { base: 'https://x/wiki', webui: `/p/${id}` } },
      labels: s.labels.get(id) || [], now: 'now',
    });
    if (rec.remove) { s.index.delete(id); return 'removed'; }
    s.index.set(id, rec);
    return rec.status;
  };
  s.send = (ev) => handleContentEvent(ev, { indexPage, recordSync: async (ok, e) => { s.syncs.push([ok, e]); }, log: (l) => s.logs.push(l) });
  return s;
}
const created = (id) => ({ eventType: 'avi:confluence:created:page', content: { id, type: 'page', version: { number: 1 } } });
const labelEvent = (kind, id, over = {}) => ({ eventType: `avi:confluence:${kind}:label`, label: { name: 'decision', prefix: 'global' }, content: { id, type: 'page' }, ...over });

test('a page created unlabelled, then labelled, is indexed by the label-added event', async () => {
  const s = site();
  s.create('10');                                   // how users make decision pages: create first ...
  await s.send(created('10'));
  assert.equal(s.index.has('10'), false, 'unlabelled: not a decision yet');
  s.labels.set('10', ['decision']);                 // ... label afterwards
  await s.send(labelEvent('added', '10'));
  assert.equal(s.index.get('10').status, 'ok');
  assert.match(s.logs.at(-1), /added:label page 10 .*\(label decision\) -> ok/);
  assert.deepEqual(s.syncs.at(-1), [true, undefined]);
});

test('removing the label removes the page from the index', async () => {
  const s = site();
  s.create('11', ['decision']);
  await s.send(created('11'));
  assert.equal(s.index.has('11'), true);
  s.labels.set('11', []);
  await s.send(labelEvent('removed', '11'));
  assert.equal(s.index.has('11'), false);
  assert.match(s.logs.at(-1), /removed:label page 11 .*-> removed/);
});

test('an unrelated label on a decision page leaves it indexed', async () => {
  const s = site();
  s.create('12', ['decision']);
  await s.send(created('12'));
  s.labels.set('12', ['decision', 'q4']);
  await s.send(labelEvent('added', '12', { label: { name: 'q4', prefix: 'global' } }));
  assert.equal(s.index.has('12'), true);
});

test('every skipped event is logged with its reason; none is silent', async () => {
  const s = site();
  await s.send({ eventType: 'avi:confluence:added:label', label: { name: 'decision' }, space: { id: '1' } });
  await s.send({ eventType: 'avi:confluence:added:label', label: { name: 'decision' }, content: { type: 'page' } });
  await s.send({ eventType: 'avi:confluence:added:label', label: { name: 'decision' }, content: { id: '5', type: 'blogpost' } });
  await s.send(undefined);
  assert.equal(s.logs.length, 4);
  assert.match(s.logs[0], /skipped .*no content in the payload/);
  assert.match(s.logs[1], /skipped .*no id/);
  assert.match(s.logs[2], /skipped .*content 5 is a blogpost, not a page/);
  assert.match(s.logs[3], /skipped unknown/);
  // a version-stale page event is also logged, as skipped
  s.create('13', ['decision']);
  await s.send(created('13'));
  await s.send(created('13'));
  assert.match(s.logs.at(-1), /created:page page 13 v1 -> skipped/);
});
