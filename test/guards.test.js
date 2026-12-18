// The guarantees that must never regress: permissions, restricted search, reconcile, malformed pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEngine } from '../src/matcher/index.js';
import { buildRecord, staleIds } from '../src/indexer/record.js';
import { RESTRICTED_MESSAGE } from '../src/check/present.js';
import { panelView, agentCheck, agentSearch, pickDecisions } from '../src/check/service.js';
import { makeStore, makeDeps, okRecord, seedDecisions } from './helpers.js';

const storage = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/DEC-3.storage.html'), 'utf8');
const byId = (id) => seedDecisions().find((d) => d.id === id);
// A site with real decisions (so sample mode is off): page ids are "p<n>" for DEC-<n>.
const realRecords = (ids) => ids.map((n) => okRecord(byId(`DEC-${n}`), `p${n}`));
const WHISPER = 'Switch STT to self-hosted Whisper to cut costs';

test('(a) a cached result never shows evidence to a user who cannot open the decision page', async () => {
  const store = makeStore(realRecords([1, 3, 6]));
  const owner = makeDeps(store, { text: WHISPER });                          // can open everything
  const outsider = makeDeps(store, { text: WHISPER, open: (p) => p !== 'p1' }); // cannot open DEC-1's page

  const seen = await panelView(owner, { issueId: '9', issueKey: 'X-9' });
  assert.equal(seen.state, 'review');
  assert.ok(seen.evidence && seen.decision.title);

  // Same issue, same text, same cache entry: the outsider gets a cache hit and still sees nothing.
  let hit;
  outsider.onCache = (h) => { hit = h; };
  const view = await panelView(outsider, { issueId: '9', issueKey: 'X-9' });
  assert.equal(hit, true, 'second view must come from the cache');
  assert.equal(view.state, 'restricted');
  assert.equal(view.message, RESTRICTED_MESSAGE);
  const json = JSON.stringify(view);
  for (const secret of [seen.evidence, seen.decision.title, seen.decision.owner, 'DEC-1', 'Deepgram']) {
    assert.equal(json.includes(secret), false, `leaked ${secret}`);
  }

  // Same through the agent surface, and when the permission check itself errors (fails closed).
  assert.equal((await agentCheck(outsider, WHISPER)).state, 'restricted');
  const broken = makeDeps(store, { text: WHISPER });
  broken.canOpenPage = async () => { throw new Error('network'); };
  assert.equal((await panelView(broken, { issueId: '9', issueKey: 'X-9' })).state, 'restricted');
});

test('(b) search_decisions never returns a restricted decision, and the count does not reveal one', async () => {
  const all = [1, 2, 3, 4, 5, 6, 7, 8];
  const store = makeStore(realRecords(all));
  const query = 'meeting'; // ranks DEC-5, DEC-7, DEC-3, DEC-1: more than the 3 we return
  const open = (restricted) => (p) => p !== restricted;

  const full = await agentSearch(makeDeps(store, { open: () => true }), query);
  assert.deepEqual(full.results.map((r) => r.id), ['DEC-5', 'DEC-7', 'DEC-3']);

  // DEC-5 is the top hit but restricted: it is absent, and the list is still full (3), not shortened.
  const hidden = await agentSearch(makeDeps(store, { open: open('p5') }), query);
  assert.deepEqual(hidden.results.map((r) => r.id), ['DEC-7', 'DEC-3', 'DEC-1']);
  const text = JSON.stringify(hidden);
  assert.equal(text.includes('DEC-5') || text.includes('incremental'), false);

  // Same shape and length as a site where the restricted decision never existed.
  const without = await agentSearch(makeDeps(makeStore(realRecords(all.filter((n) => n !== 5)))), query);
  assert.deepEqual(hidden.results.map((r) => r.id), without.results.map((r) => r.id));
  assert.deepEqual(Object.keys(hidden).sort(), Object.keys(without).sort()); // no "hidden results" hint field

  // Fewer matches than the cap: restricting one still equals the baseline (1 hit -> 1 hit).
  const few = 'speech to text transcription vendor'; // DEC-1, DEC-10
  const fewHidden = await agentSearch(makeDeps(store, { open: open('p1') }), few);
  const fewWithout = await agentSearch(makeDeps(makeStore(realRecords(all.filter((n) => n !== 1)))), few);
  assert.equal(fewHidden.results.length, fewWithout.results.length);
  assert.equal(fewHidden.results.some((r) => r.id === 'DEC-1'), false);

  // Everything restricted: empty, with no wording about hidden results. A failing check also hides.
  const none = await agentSearch(makeDeps(store, { open: () => false }), query);
  assert.deepEqual(none.results, []);
  assert.equal(JSON.stringify(none).toLowerCase().includes('restrict'), false);
  const broken = makeDeps(store);
  broken.canOpenPage = async () => { throw new Error('network'); };
  assert.deepEqual((await agentSearch(broken, query)).results, []);
});

test('(c) a deleted or unlabelled decision stops alerting after reconcile', () => {
  const redis = { ...byId('DEC-6'), id: 'DEC-50', title: 'Cache layer', scope: 'application caching', aliases: ['cache', 'caching'],
    component: 'Caching', chosen: 'Redis', rejected: [{ name: 'Memcached', reason: 'no persistence' }], constraints: [] };
  const records = [okRecord(redis, 'p50'), ...realRecords([6, 3])];
  const ticket = 'Switch the cache to Memcached';
  const alertOf = (recs) => buildEngine(pickDecisions(recs).decisions).checkChange(ticket);

  const before = alertOf(records);
  assert.equal(before.alert, true);
  assert.equal(before.decision.id, 'DEC-50');

  // The page was deleted, trashed or unlabelled: the CQL search no longer finds it.
  const found = ['p6', 'p3'];
  const stale = staleIds(found, records);
  assert.deepEqual(stale, ['p50']);
  const after = alertOf(records.filter((r) => !stale.includes(r.pageId)));
  assert.equal(after.alert, false);
  assert.notEqual(after.decision?.id, 'DEC-50');

  // Everything still found: nothing removed.
  assert.deepEqual(staleIds(['p50', 'p6', 'p3'], records), []);
});

test('(d) a malformed page never alerts', async () => {
  // Parseable-looking page that breaks the template: no Component, no Chosen.
  const bad = buildRecord({
    page: { id: '77', status: 'current', title: 'DEC-77: Cache', version: { number: 1 },
      body: { storage: { value: '<p>Title: DEC-77: Cache</p><p>Status: ACTIVE</p><p>Rejected options:</p><ul><li>Memcached (slow)</li></ul><p>Constraints:</p><ul><li>Must not use Memcached</li></ul>' } },
      _links: { base: 'https://x/wiki', webui: '/p/77' } },
    labels: ['decision'], now: 'T',
  });
  assert.equal(bad.status, 'malformed');
  assert.equal(bad.decision, undefined);

  const store = makeStore([...realRecords([6, 3]), bad]);
  const view = await panelView(makeDeps(store, { text: 'Switch the cache to Memcached' }), { issueId: '5', issueKey: 'X-5' });
  assert.equal(view.state, 'quiet');
  assert.equal(JSON.stringify(view).includes('DEC-77'), false);
  assert.equal(pickDecisions(store.records).decisions.some((d) => d.id === 'DEC-77'), false);

  // A real storage-format page that parses fine is the control: it does reach the engine.
  assert.equal(buildRecord({ page: { id: '3', status: 'current', title: 'DEC-3', version: { number: 1 }, body: { storage: { value: storage } }, _links: { base: 'b', webui: '/w' } }, labels: ['decision'], now: 'T' }).status, 'ok');
});
