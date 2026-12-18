import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panelView, agentCheck, checkIssue } from '../src/check/service.js';
import { makeStore, makeDeps, okRecord, seedDecisions } from './helpers.js';

const real = (ns) => ns.map((n) => okRecord(seedDecisions()[n - 1], `p${n}`));
const WHISPER = 'Switch STT to self-hosted Whisper';
const args = { issueId: '1', issueKey: 'X-1' };

test('a receipt cache hit reads the state and the cache entry only: no record reads', async () => {
  const store = makeStore(real([1, 3, 6]));
  const deps = makeDeps(store, { text: WHISPER });
  let hit;
  deps.onCache = (h) => { hit = h; };
  await checkIssue(deps, args); // miss: loads the index once
  assert.equal(hit, false);
  assert.equal(store.recordReads, 1);

  // A different container: a cold module scope must not matter on a hit.
  const cold = makeDeps(store, { text: WHISPER });
  cold.onCache = (h) => { hit = h; };
  store.recordReads = 0; store.calls.get = 0; store.calls.set = 0;
  const r = await checkIssue(cold, args);
  assert.equal(hit, true);
  assert.equal(r.cached, true);
  assert.equal(store.recordReads, 0, 'a hit lists no records');
  assert.deepEqual({ ...store.calls }, { get: 2, set: 0 }, 'one meta read plus the cache read');
});

test('a hit is still permission-checked per viewer: the cached page id gates the evidence', async () => {
  const store = makeStore(real([1, 3, 6]));
  await panelView(makeDeps(store, { text: WHISPER }), args); // fill the cache
  store.recordReads = 0;
  const seen = [];
  const allowed = await panelView(makeDeps(store, { text: WHISPER, open: (id) => { seen.push(id); return true; } }), args);
  const denied = await panelView(makeDeps(store, { text: WHISPER, open: () => false }), args);
  assert.equal(store.recordReads, 0);
  assert.ok(seen.length === 1 && /^p\d+$/.test(seen[0]), `checked the decision's page: ${seen}`);
  assert.ok(allowed.decision, 'a viewer who can open the page sees the decision');
  assert.equal(denied.decision, undefined, 'a viewer who cannot sees no decision');
  assert.equal(denied.state, 'restricted');
});

test('the built engine is kept across checks and rebuilt only when the generation changes', async () => {
  const store = makeStore(real([1, 3, 6]));
  const deps = makeDeps(store, { text: 'Switch STT to self-hosted Whisper' });
  await agentCheck(deps, 'Switch STT to self-hosted Whisper');
  await agentCheck(deps, 'Add retry to the export job');
  await agentCheck(deps, 'Replace the transcription service');
  assert.equal(store.recordReads, 1, 'three different checks, one load');

  store.bump(); // the index changed
  await agentCheck(deps, 'Add retry to the export job');
  assert.equal(store.recordReads, 2, 'a new generation reloads');
  await agentCheck(deps, 'Add retry to the export job');
  assert.equal(store.recordReads, 2);

  // The reloaded engine sees the new decision.
  store.records.push(okRecord({ ...seedDecisions()[5], id: 'DEC-60', title: 'Quokka ledger storage', chosen: 'Quokkadb', rejected: [] }, 'p60'));
  store.bump();
  await agentCheck(deps, 'x');
  assert.equal(store.recordReads, 3);
});

test('a mode flip (sample <-> real) is never served a stale receipt, with or without a generation bump', async () => {
  const store = makeStore([]); // no real decisions: sample mode
  let hit;
  const run = async () => { const d = makeDeps(store, { text: WHISPER }); d.onCache = (h) => { hit = h; }; return panelView(d, args); };
  const asSample = await run();
  assert.equal(asSample.sample, true);
  assert.equal((await run()).sample, true); assert.equal(hit, true);

  store.records.push(...real([1, 3, 6])); // flips to real, same generation
  const asReal = await run();
  assert.equal(hit, false, 'the sample receipt was not reused for the real index');
  assert.equal(asReal.sample, undefined);

  store.records.length = 0; store.bump(); // and back to sample
  const back = await run();
  assert.equal(hit, false);
  assert.equal(back.sample, true);
});
