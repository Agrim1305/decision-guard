import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_TEXTS } from '../src/sample/texts.js';
import { sampleDecisions, TEMPLATE_URL, SAMPLE_BANNER } from '../src/sample/index.js';
import { pickDecisions, panelView, agentCheck, agentSearch, lozenge } from '../src/check/service.js';
import { makeStore, makeDeps, okRecord, seedDecisions } from './helpers.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('bundled sample module equals seed/decisions byte for byte (run npm run gen:sample)', () => {
  const dir = join(root, 'seed/decisions');
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  assert.deepEqual(SAMPLE_TEXTS, files.map((f) => readFileSync(join(dir, f), 'utf8')));
  assert.equal(sampleDecisions().length, files.length);
});

const ticket = (text, store = makeStore()) => panelView(makeDeps(store, { text }), { issueId: '1', issueKey: 'X-1' });

test('README tickets on samples: alert, quiet, alert from the ACTIVE decision (not the superseded one)', async () => {
  const whisper = await ticket('Switch STT to self-hosted Whisper');
  assert.equal(whisper.state, 'review');
  assert.equal(whisper.decision.id, 'DEC-1');

  const mongo = await ticket('Log clickstream analytics events to MongoDB');
  assert.equal(mongo.state, 'quiet');

  const polly = await ticket('Switch voice replies to Amazon Polly');
  assert.equal(polly.state, 'review');
  assert.equal(polly.decision.id, 'DEC-10');
  assert.equal(polly.decision.status, 'ACTIVE');
});

test('sample receipts are labelled everywhere: banner, flag, template link, lozenge, agent output', async () => {
  const v = await ticket('Switch STT to self-hosted Whisper');
  assert.equal(v.sample, true);
  assert.equal(v.banner, SAMPLE_BANNER);
  assert.equal(v.banner, "Sample decisions: add Confluence pages labelled 'decision' to use your own");
  assert.equal(v.decision.link, TEMPLATE_URL);
  assert.match(v.status.value.label, /\(sample\)/);
  assert.equal((await ticket('Add CSV export for action items')).sample, true); // quiet too

  const d = makeDeps(makeStore(), { text: 'Switch STT to self-hosted Whisper' });
  assert.match((await lozenge(d, { issueId: '2', issueKey: 'X-2' })).value.label, /sample/);
  const a = await agentCheck(makeDeps(makeStore()), 'Switch STT to self-hosted Whisper');
  assert.equal(a.sample, true);
  assert.equal(a.decision.link, TEMPLATE_URL);
  const s = await agentSearch(makeDeps(makeStore()), 'speech to text transcription');
  assert.ok(s.sample && s.results.length && s.results.every((r) => r.sample && r.link === TEMPLATE_URL));
});

test('sample checks are not audited (they must not feed the drift signal)', async () => {
  const d = makeDeps(makeStore());
  await agentCheck(d, 'Switch STT to self-hosted Whisper');
  assert.equal(d.audit.length, 0);
});

test('(e) sample mode turns off once a real decision is indexed, even with a cached sample answer', async () => {
  const store = makeStore();
  const deps = makeDeps(store, { text: 'Switch STT to self-hosted Whisper' });
  assert.equal(pickDecisions(store.records).sample, true);
  const first = await panelView(deps, { issueId: '7', issueKey: 'X-7' });
  assert.equal(first.sample, true);

  // A real decision about something else arrives; the indexer writes it and bumps the generation.
  const real = { ...seedDecisions()[5], id: 'DEC-60' }; // frontend framework, not speech
  store.records.push(okRecord(real, 'p60'));
  store.bump();

  assert.equal(pickDecisions(store.records).sample, false);
  const after = await panelView(deps, { issueId: '7', issueKey: 'X-7' });
  assert.equal(after.sample, undefined);
  assert.equal(after.state, 'quiet'); // the sample DEC-1 no longer alerts
  assert.equal(after.banner, undefined);
});

test('cache written before a receipt-logic change (or by older code) is not reused', async () => {
  const { cacheHash, RECEIPT_VERSION, GEN_KEY } = await import('../src/check/service.js');
  const store = makeStore();
  const text = 'Switch STT to self-hosted Whisper';
  const gen = await store.kv.get(GEN_KEY);
  const staleQuiet = { classification: 'NO_MATCH', alert: false, matched: [], candidates: [] }; // what old logic wrongly said
  const { createHash } = await import('node:crypto');
  const { MATCHER_VERSION } = await import('../src/matcher/index.js');

  const entries = {
    'previous receipt version': cacheHash({ gen, sample: true, text, receiptVersion: RECEIPT_VERSION - 1 }),
    // the key format that shipped before receipt versions and mode existed
    'legacy key format': createHash('sha256').update(`${MATCHER_VERSION}|${gen}|${text}`).digest('hex'),
  };
  for (const [name, hash] of Object.entries(entries)) {
    await store.kv.set('check:1', { hash, receipt: staleQuiet, sample: false });
    const deps = makeDeps(store, { text });
    let hit;
    deps.onCache = (h) => { hit = h; };
    const v = await panelView(deps, { issueId: '1', issueKey: 'X-1' });
    assert.equal(hit, false, `${name} entry must be a miss`);
    assert.equal(v.state, 'review', name);
    assert.equal(v.decision.id, 'DEC-1');
  }
});

test('a cached sample answer is not reused once the mode is real, even if the generation did not change', async () => {
  const store = makeStore();
  const deps = makeDeps(store, { text: 'Switch STT to self-hosted Whisper' });
  assert.equal((await panelView(deps, { issueId: '3', issueKey: 'X-3' })).sample, true);
  store.records.push(okRecord({ ...seedDecisions()[5], id: 'DEC-60' }, 'p60')); // no store.bump()
  let hit;
  deps.onCache = (h) => { hit = h; };
  const v = await panelView(deps, { issueId: '3', issueKey: 'X-3' });
  assert.equal(hit, false);
  assert.equal(v.sample, undefined);
});
