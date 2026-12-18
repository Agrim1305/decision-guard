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
