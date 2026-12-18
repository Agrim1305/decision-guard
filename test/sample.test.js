import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_FILES } from '../src/sample/texts.js';
import { sampleDecisions, SAMPLE_BANNER, REPO_BLOB } from '../src/sample/index.js';
import { existsSync } from 'node:fs';
import { parseDecision } from '../src/matcher/index.js';
import { pickDecisions, panelView, agentCheck, agentSearch, lozenge } from '../src/check/service.js';
import { makeStore, makeDeps, okRecord, seedDecisions } from './helpers.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('bundled sample module equals seed/decisions byte for byte (run npm run gen:sample)', () => {
  const dir = join(root, 'seed/decisions');
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  assert.deepEqual(SAMPLE_FILES, files.map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') })));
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
  assert.equal(v.decision.link, `${REPO_BLOB}seed/decisions/DEC-01.md?plain=1`);
  assert.match(v.status.value.label, /\(sample\)/);
  assert.equal((await ticket('Add CSV export for action items')).sample, true); // quiet too

  const d = makeDeps(makeStore(), { text: 'Switch STT to self-hosted Whisper' });
  assert.match((await lozenge(d, { issueId: '2', issueKey: 'X-2' })).value.label, /sample/);
  const a = await agentCheck(makeDeps(makeStore()), 'Switch STT to self-hosted Whisper');
  assert.equal(a.sample, true);
  assert.equal(a.decision.link, `${REPO_BLOB}seed/decisions/DEC-01.md?plain=1`);
  const s = await agentSearch(makeDeps(makeStore()), 'speech to text transcription');
  assert.ok(s.sample && s.results.length && s.results.every((r) => r.sample && r.link.startsWith(REPO_BLOB)));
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
  const { cacheHash, RECEIPT_VERSION, INDEX_KEY } = await import('../src/check/service.js');
  const store = makeStore();
  const text = 'Switch STT to self-hosted Whisper';
  const { gen } = await store.kv.get(INDEX_KEY);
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

test('every sample decision links to its own seed file, which exists in the repo and is that decision', () => {
  const decisions = sampleDecisions();
  assert.equal(decisions.length, 11);
  for (const d of decisions) {
    const url = d.source.url;
    assert.ok(url.startsWith(REPO_BLOB), url);
    assert.equal(url.includes('#'), false, 'must not be the README anchor');
    assert.ok(url.endsWith('?plain=1'), 'plain=1 shows the file line by line');
    const rel = url.slice(REPO_BLOB.length).replace(/\?plain=1$/, '');
    assert.match(rel, /^seed\/decisions\/DEC-\d+\.md$/);
    assert.ok(existsSync(join(root, rel)), `${rel} must exist`);
    assert.equal(parseDecision(readFileSync(join(root, rel), 'utf8')).decision.id, d.id, `${rel} holds ${d.id}`);
  }
  assert.equal(new Set(decisions.map((d) => d.source.url)).size, 11); // one file each
});

test('Related links in sample mode use the same per-file link', async () => {
  const mongo = await ticket('Log clickstream analytics events to MongoDB');
  assert.equal(mongo.related.id, 'DEC-3');
  assert.equal(mongo.related.link, `${REPO_BLOB}seed/decisions/DEC-03.md?plain=1`);
});

test('a receipt cached before the link change is not reused; its sample link points to seed/decisions/', async () => {
  const { cacheHash, RECEIPT_VERSION, INDEX_KEY } = await import('../src/check/service.js');
  assert.ok(RECEIPT_VERSION >= 3, 'receipts cached before the ?plain=1 link change must not be reused');
  const store = makeStore();
  const text = 'Switch STT to self-hosted Whisper';
  const { gen } = await store.kv.get(INDEX_KEY);
  const oldLink = 'https://github.com/Agrim1305/decision-guard#decision-template';
  const old = (await ticket(text)); // a current-shape receipt, then rewritten to the old link
  const staleReceipt = { ...old, decision: { ...old.decision, link: oldLink } };
  // Written by the previous receipt version (links were the README anchor).
  await store.kv.set('check:1', { hash: cacheHash({ gen, sample: true, text, receiptVersion: RECEIPT_VERSION - 1 }), receipt: staleReceipt, sample: true });
  const deps = makeDeps(store, { text });
  let hit;
  deps.onCache = (h) => { hit = h; };
  const v = await panelView(deps, { issueId: '1', issueKey: 'X-1' });
  assert.equal(hit, false);
  assert.ok(v.decision.link.startsWith(`${REPO_BLOB}seed/decisions/`), v.decision.link);
  assert.notEqual(v.decision.link, oldLink);

  // And the same holds for every surface that returns a sample receipt.
  assert.match((await agentCheck(makeDeps(makeStore()), text)).decision.link, /\/seed\/decisions\/DEC-01\.md\?plain=1$/);
});

test('agent tool output in sample mode carries sample: true and the banner, for check and search', async () => {
  const c = await agentCheck(makeDeps(makeStore()), 'Switch STT to self-hosted Whisper');
  assert.equal(c.sample, true);
  assert.ok(c.banner);
  const s = await agentSearch(makeDeps(makeStore()), 'speech to text transcription');
  assert.equal(s.sample, true);
  assert.ok(s.results.length && s.results.every((r) => r.sample === true));
  // and not in real mode
  const real = await agentCheck(makeDeps(makeStore([okRecord(seedDecisions()[0], 'p1')])), 'Switch STT to self-hosted Whisper');
  assert.equal(real.sample, undefined);
});

test('the Rovo agent prompt tells it to label samples and keep owner names as plain text', async () => {
  const { readFileSync } = await import('node:fs');
  const m = readFileSync(new URL('../forge-app/manifest.yml', import.meta.url), 'utf8');
  assert.match(m, /field sample set to true/);
  assert.match(m, /Sample decision \(this site has no decision pages yet\):/);
  assert.match(m, /never call it a recorded team decision/);
  assert.match(m, /owner names as plain text, never as links or mentions/);
});

test('search results carry linkText, link, and scope/excludes when present; sample flag on each', async () => {
  const s = await agentSearch(makeDeps(makeStore()), 'mongodb analytics events');
  assert.ok(s.results.length);
  for (const r of s.results) {
    assert.match(r.linkText, /^DEC-\d+: \S/);
    assert.equal(r.linkText, `${r.id}: ${r.title}`);
    assert.ok(r.link);
    assert.equal(r.sample, true);
  }
  const withExcl = s.results.find((r) => r.excludes);
  assert.ok(withExcl, 'a seed decision with Excludes shows it');
  assert.ok(Array.isArray(withExcl.excludes) && withExcl.excludes.every((x) => typeof x === 'string'));
  assert.ok(s.results.some((r) => r.scope));
  const real = await agentSearch(makeDeps(makeStore([okRecord(seedDecisions()[2], 'p3')])), 'database');
  for (const r of real.results) { assert.equal(r.sample, undefined); assert.match(r.linkText, /^DEC-\d+: /); }
});

test('the agent prompt requires linkText, Scope and Excludes in search answers', async () => {
  const { readFileSync } = await import('node:fs');
  const m = readFileSync(new URL('../forge-app/manifest.yml', import.meta.url), 'utf8');
  assert.match(m, /write its name as plain text first using the linkText field/);
  assert.match(m, /then the URL on its own line labelled Source/);
  assert.match(m, /In sample mode never use the phrase recorded team decision/);
  assert.match(m, /sample decision DEC-1/);
  assert.match(m, /always include Scope and Excludes when present/);
  assert.match(m, /sample label and the plain-text owner rule to search results/);
});

test('no sample-mode output (panel, MCP check, MCP search, headlines) says "recorded team decision"', async () => {
  const { reviewHeadline, quietHeadline } = await import('../src/check/present.js');
  const panel = await panelView(makeDeps(makeStore(), { text: 'Switch STT to self-hosted Whisper' }), { issueId: '1', issueKey: 'X-1' });
  const quiet = await panelView(makeDeps(makeStore(), { text: 'Add CSV export' }), { issueId: '2', issueKey: 'X-2' });
  const check = await agentCheck(makeDeps(makeStore()), 'Switch STT to self-hosted Whisper');
  const checkQuiet = await agentCheck(makeDeps(makeStore()), 'Add CSV export');
  const search = await agentSearch(makeDeps(makeStore()), 'speech to text transcription');
  assert.equal(panel.state, 'review');
  const out = JSON.stringify([panel, quiet, check, checkQuiet, search, reviewHeadline('CONTRADICTS', true), reviewHeadline('ALREADY_DECIDED', true), quietHeadline(true)]);
  assert.equal(/recorded team decision/i.test(out), false, out.match(/.{40}recorded team decision.{20}/i)?.[0]);
  assert.match(check.message, /sample decision/);
  assert.equal(reviewHeadline('CONTRADICTS', true), 'This work may conflict with a sample decision.');
  // real mode unchanged
  assert.equal(reviewHeadline('CONTRADICTS', false), 'This work may conflict with a recorded team decision.');
  const real = await agentCheck(makeDeps(makeStore([okRecord(seedDecisions()[0], 'p1')])), 'Switch STT to self-hosted Whisper');
  assert.match(real.message, /recorded team decision/);
});
