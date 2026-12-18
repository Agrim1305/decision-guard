import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDecision, buildEngine } from '../src/matcher/index.js';
import { present, statusFor, RESTRICTED_MESSAGE } from '../src/check/present.js';
import { originalTerms, withOriginalTerms } from '../src/check/terms.js';
import { adfToText, issueText } from '../src/jira/adf-text.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const decisions = readdirSync(join(root, 'seed/decisions')).sort().map((f) => {
  const d = parseDecision(readFileSync(join(root, 'seed/decisions', f), 'utf8')).decision;
  d.source = { url: `https://x/wiki/${d.id}` };
  return d;
});
const engine = buildEngine(decisions);
const view = (summary, canSee) => present(engine.checkChange(issueText({ summary })), canSee);

test('VOX-1 (conflict) shows an amber review with the full receipt', () => {
  const v = view('Switch STT to self-hosted Whisper to cut costs');
  assert.equal(v.state, 'review');
  assert.equal(v.status.value.label, 'Review suggested');
  assert.equal(v.status.value.type, 'moved');
  assert.equal(v.decision.id, 'DEC-1');
  assert.ok(v.decision.owner && v.decision.date && v.decision.link);
  assert.ok(v.matched.length && v.evidence && v.verify);
});

test('VOX-9 (branch protection, implements the decision) stays quiet', () => {
  const v = view('Set up a branch protection rule requiring one review on main');
  assert.equal(v.state, 'quiet');
  assert.equal(v.status.value.label, 'No conflicts');
});

test('ALREADY_DECIDED is amber too (VOX-5)', () => {
  const v = view('Evaluate alternative speech-to-text vendors');
  assert.equal(v.state, 'review');
  assert.equal(v.classification, 'ALREADY_DECIDED');
});

test('a user who cannot open the decision page sees no details', () => {
  const v = view('Switch STT to self-hosted Whisper to cut costs', false);
  assert.deepEqual(Object.keys(v).sort(), ['message', 'state', 'status']);
  assert.equal(v.message, RESTRICTED_MESSAGE);
  assert.equal(JSON.stringify(v).includes('DEC-1'), false);
});

test('adfToText keeps sentence boundaries; issueText joins summary and description', () => {
  const adf = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Use Whisper' }, { type: 'hardBreak' }, { type: 'text', text: 'locally' }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cheap' }] }] }] },
  ] };
  assert.equal(adfToText(adf).replace(/\n+/g, '|'), 'Use Whisper|locally|cheap|');
  assert.equal(issueText({ summary: 'S', description: adf }).startsWith('S\nUse Whisper'), true);
  assert.equal(issueText({ summary: 'S', description: null }), 'S');
});

test('statusFor is quiet for non-alerts', () => {
  assert.equal(statusFor({ alert: false }).value.label, 'No conflicts');
});

test('matched terms are the ticket\'s own words, not internal tokens', () => {
  const text = 'Switch STT to self-hosted Whisper to cut costs';
  const r = withOriginalTerms(engine.checkChange(text), text);
  assert.deepEqual(r.matched, ['self-hosted', 'Whisper']);
  assert.deepEqual(originalTerms('We use Postgres', ['postgresql', 'database']), ['Postgres']); // unwritten concepts dropped
  assert.deepEqual(originalTerms('', ['x']), []);
});

test('forAgent drops the lozenge and adds a message and the advisory note', async () => {
  const { forAgent, ADVISORY } = await import('../src/check/present.js');
  const a = forAgent(view('Switch STT to self-hosted Whisper to cut costs'));
  assert.equal(a.status, undefined);
  assert.equal(a.decision.id, 'DEC-1');
  assert.equal(a.advisory, ADVISORY);
  assert.match(forAgent(view('Add CSV export for action items')).message, /No conflict/);
  assert.equal(JSON.stringify(forAgent(view('Switch STT to self-hosted Whisper', false))).includes('DEC-1'), false);
});

test('drift note appears at 3 distinct contradicted issues in 30 days, latest entry per issue wins', async () => {
  const { driftNote } = await import('../src/check/drift.js');
  const now = Date.now();
  const e = (issueKey, classification, at = now - 1000) => ({ issueKey, decisionId: 'DEC-1', classification, at });
  assert.equal(driftNote('DEC-1', [e('A-1', 'CONTRADICTS'), e('A-2', 'CONTRADICTS')], now), null);
  const three = [e('A-1', 'CONTRADICTS'), e('A-1', 'CONTRADICTS', now - 500), e('A-2', 'CONTRADICTS'), e('A-3', 'CONTRADICTS')];
  assert.equal(driftNote('DEC-1', three, now), 'This decision has been contradicted 3 times in 30 days. Owner review suggested.');
  assert.equal(driftNote('DEC-1', [...three, e('A-3', 'NO_MATCH', now - 10)], now), null); // A-3 no longer contradicts
  const note = 'x';
  assert.equal(present(engine.checkChange('Switch STT to self-hosted Whisper'), true, note).drift, note);
});
