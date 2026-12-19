import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentCheck, panelView, lozenge, RECEIPT_VERSION } from '../src/check/service.js';
import { summarize, niceDate, alertLabel } from '../src/check/summary.js';
import { saveReview, undoReview, reviewFor, CHOICES } from '../src/check/review.js';
import { revisitList, onlyVisible, nextDecisionNumber, draftReplacement } from '../src/check/revisit.js';
import { validateDecisionText } from '../src/check/validate.js';
import { makeStore, makeDeps, okRecord, seedDecisions } from './helpers.js';

const real = (ns) => ns.map((n) => okRecord(seedDecisions()[n - 1], `p${n}`));
const check = (text, records) => agentCheck(makeDeps(makeStore(records), { text }), text);

// ---- 1. plain-English summaries ----
test('summary: rejected option names what the team chose instead, with date, reason and owner', async () => {
  const r = await check('Switch STT to self-hosted Whisper', real([1, 3, 6]));
  assert.equal(r.rule, 'rejected-option');
  assert.match(r.summary, /^This work goes against a team decision\. On \d{1,2} \w{3} \d{4} the team chose Deepgram streaming API instead of Self-hosted Whisper \(.+\)\. .+ made this call, so check with them before starting\.$/);
  assert.equal(r.classification, 'CONTRADICTS');
});

test('summary: constraint and already-decided read differently, from real receipts', async () => {
  const records = real([1, 2, 3, 4, 6, 7]);
  const con = await check('Record meetings automatically without asking participants', records);
  assert.equal(con.rule, 'constraint');
  assert.match(con.summary, /^This work breaks a rule in a team decision\. DEC-7 says: Must not .+\. .+ made this call, so check with them before starting\.$/);
  const dec = await check('Evaluate alternative speech-to-text vendors', records);
  assert.equal(dec.classification, 'ALREADY_DECIDED');
  assert.match(dec.summary, /^This was already decided\. On .+ the team chose Deepgram streaming API\. Reuse that decision, or check with .+ before reopening it\.$/);
});

test('summary: reverses-chosen says the work moves away from the decision', () => {
  const view = { classification: 'CONTRADICTS', rule: 'reverses-chosen', evidence: 'Chosen option: Sentry with structured JSON logs', decision: { id: 'DEC-8', owner: 'Lee K.', date: '2026-09-10', chosen: 'Sentry with structured JSON logs' } };
  assert.equal(summarize(view), 'This work moves away from a team decision. On 10 Sep 2026 the team chose Sentry with structured JSON logs. Lee K. made this call, so check with them before starting.');
  assert.match(summarize(view, true), /^This work moves away from a sample decision\. On 10 Sep 2026 the sample decision chose/);
});

test('summary: constraint sentence quotes the rule (built from the receipt fields)', () => {
  const view = { classification: 'CONTRADICTS', rule: 'constraint', evidence: 'Constraint: Must not store raw audio for more than 30 days', decision: { id: 'DEC-7', owner: 'Sam T.', date: '2026-09-02', chosen: 'x' } };
  assert.equal(summarize(view), 'This work breaks a rule in a team decision. DEC-7 says: Must not store raw audio for more than 30 days. Sam T. made this call, so check with them before starting.');
});

test('summary: sample mode says sample decision, never "team decision" or "the team"', async () => {
  const r = await check('Switch STT to self-hosted Whisper', []);
  assert.equal(r.sample, true);
  assert.match(r.summary, /^This work goes against a sample decision\. On .+ the sample decision chose Deepgram/);
  assert.equal(/team/i.test(r.summary.replace(/Priya N\./, '')), false, r.summary);
  const dec = await check('Evaluate alternative speech-to-text vendors', []);
  assert.match(dec.summary, /sample decision chose/);
});

test('summary: field names kept, labels and dates are plain', () => {
  assert.equal(niceDate('2026-08-28'), '28 Aug 2026');
  assert.equal(niceDate(''), '');
  assert.equal(alertLabel('CONTRADICTS'), 'Goes against a team decision');
  assert.equal(alertLabel('ALREADY_DECIDED'), 'Already decided');
  assert.equal(alertLabel('CONTRADICTS', true), 'Goes against a sample decision');
  assert.equal(alertLabel('ALREADY_DECIDED', true), 'Already decided');
  assert.equal(summarize({ classification: 'CONTRADICTS', rule: 'rejected-option', evidence: 'x', decision: { id: 'D', chosen: 'A', owner: 'Unknown' } }), 'This work goes against a team decision. The team chose A. Check with the decision owner before starting.');
  assert.ok(RECEIPT_VERSION >= 6, 'cached receipts from before the summary must not be reused');
});

test('the panel view and the agent output carry the same summary, and classification fields are unchanged', async () => {
  const records = real([1, 3, 6]);
  const text = 'Switch STT to self-hosted Whisper';
  const panel = await panelView(makeDeps(makeStore(records), { text }), { issueId: '1', issueKey: 'X-1' });
  const agent = await agentCheck(makeDeps(makeStore(records), { text }), text);
  assert.equal(panel.summary, agent.summary);
  assert.equal(agent.classification, 'CONTRADICTS');
  assert.equal(agent.state, 'review');
});

// ---- 2. mark reviewed ----
const memKv = () => { const m = new Map(); return { m, get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } }; };

test('review: saved with who, choice and when; undo removes it; bad input is refused', async () => {
  const kv = memKv();
  const ok = await saveReview(kv, { issueKey: 'VOX-1', decisionId: 'DEC-1', accountId: 'acc-1', choice: 'exception', now: 1000 });
  assert.equal(ok.ok, true);
  assert.deepEqual(await kv.get('review:VOX-1:DEC-1'), { accountId: 'acc-1', choice: 'exception', at: 1000 });
  assert.equal((await reviewFor(kv, 'VOX-1', 'DEC-1')).label, 'Approved exception');
  assert.equal((await saveReview(kv, { issueKey: 'VOX-1', decisionId: 'DEC-1', accountId: 'a', choice: 'nope', now: 1 })).ok, false);
  assert.equal((await saveReview(kv, { issueKey: '../x', decisionId: 'DEC-1', accountId: 'a', choice: 'followed', now: 1 })).ok, false);
  assert.equal((await saveReview(kv, { issueKey: 'VOX-1', decisionId: 'DEC-1', accountId: '', choice: 'followed', now: 1 })).ok, false);
  await undoReview(kv, { issueKey: 'VOX-1', decisionId: 'DEC-1' });
  assert.equal(await reviewFor(kv, 'VOX-1', 'DEC-1'), null);
  assert.deepEqual(Object.values(CHOICES), ["Still valid, we'll follow it", 'Approved exception', 'Decision looks outdated']);
});

test('a reviewed alert comes back with its review and a "Reviewed" lozenge; undo restores the alert; samples are not reviewed', async () => {
  const kv = memKv();
  const records = real([1, 3, 6]);
  const deps = () => ({ ...makeDeps(makeStore(records), { text: 'Switch STT to self-hosted Whisper' }), reviewFor: (k, d) => reviewFor(kv, k, d) });
  const args = { issueId: '1', issueKey: 'VOX-1' };
  assert.equal((await panelView(deps(), args)).review, undefined);
  await saveReview(kv, { issueKey: 'VOX-1', decisionId: 'DEC-1', accountId: 'acc-9', choice: 'followed', now: 5 });
  const v = await panelView(deps(), args);
  assert.equal(v.review.accountId, 'acc-9');
  assert.equal(v.status.value.label, 'Reviewed');
  assert.equal((await lozenge(deps(), args)).value.label, 'Reviewed');
  await undoReview(kv, { issueKey: 'VOX-1', decisionId: 'DEC-1' });
  assert.equal((await panelView(deps(), args)).review, undefined);
  assert.equal((await lozenge(deps(), args)).value.label, 'Review suggested');
  const sampleDeps = { ...makeDeps(makeStore([]), { text: 'Switch STT to self-hosted Whisper' }), reviewFor: async () => ({ choice: 'followed', accountId: 'x', at: 1 }) };
  assert.equal((await panelView(sampleDeps, args)).review, undefined);
});

// ---- 3 + 4. revisit and draft ----
const now = Date.parse('2026-12-18T12:00:00Z');
const aud = (issueKey, decisionId, daysAgo, over = {}) => ({ issueKey, decisionId, classification: 'CONTRADICTS', at: now - daysAgo * 86400000, ...over });
const rv = (issue, dec, choice) => ({ key: `review:${issue}:${dec}`, choice });

test('revisit: ranked by challenges in 30 days, review counts by choice, highlight at 2 "outdated"', () => {
  const audit = [aud('V-1', 'DEC-1', 1), aud('V-2', 'DEC-1', 2), aud('V-3', 'DEC-1', 3), aud('V-4', 'DEC-1', 4), aud('V-5', 'DEC-3', 1), aud('V-6', 'DEC-3', 40), aud('V-7', 'DEC-3', 2, { classification: 'NO_MATCH' })];
  const reviews = [rv('V-1', 'DEC-1', 'outdated'), rv('V-2', 'DEC-1', 'outdated'), rv('V-3', 'DEC-1', 'followed'), rv('V-5', 'DEC-3', 'outdated')];
  const list = revisitList({ audit, reviews, now });
  assert.deepEqual(list.map((x) => x.id), ['DEC-1', 'DEC-3']);
  assert.equal(list[0].sentence, 'DEC-1 was challenged 4 times this month; 2 reviewers said it looks outdated. Worth revisiting.');
  assert.equal(list[0].highlight, true);
  assert.deepEqual(list[0].reviews, { followed: 1, exception: 0, outdated: 2 });
  assert.equal(list[1].sentence, 'DEC-3 was challenged 1 time this month; 1 reviewer said it looks outdated.');
  assert.equal(list[1].highlight, false);
  assert.deepEqual(revisitList({ audit: [], reviews: [], now }), [], 'empty: nothing under pressure');
});

test('revisit: a decision the viewer cannot open is not listed; a failed permission search lists nothing', () => {
  const list = revisitList({ audit: [aud('V-1', 'DEC-1', 1), aud('V-2', 'DEC-3', 1)], reviews: [], now });
  const pageIdOf = new Map([['DEC-1', 'p1'], ['DEC-3', 'p3']]);
  assert.deepEqual(onlyVisible(list, pageIdOf, new Set(['p3'])).map((x) => x.id), ['DEC-3']);
  assert.deepEqual(onlyVisible(list, pageIdOf, null), []);
  assert.deepEqual(onlyVisible(list, new Map(), new Set(['p1', 'p3'])), []);
});

test('draft: next number, Supersedes, ticket keys and counts; Chosen is a placeholder unless every challenge named one option', () => {
  const decision = seedDecisions()[0];
  const base = { challenges: 2, tickets: ['VOX-1', 'VOX-11'], reviews: { followed: 1, exception: 0, outdated: 2 } };
  assert.equal(nextDecisionNumber(['DEC-1', 'DEC-12', 'DEC-104']), 105);
  const mixed = draftReplacement({ decision, item: { ...base, options: ['Whisper', 'Google STT'] }, nextNumber: 12, today: '2026-12-18' });
  assert.match(mixed, /^Title: DEC-12: <short title for the replacement of DEC-1>\nStatus: ACTIVE\nSupersedes: DEC-1\n/m);
  assert.match(mixed, /Chosen: <the option the team now chooses>/);
  assert.match(mixed, /Context: DEC-1 was challenged 2 times in 30 days by VOX-1, VOX-11\. Reviews: 2 said it looks outdated, 0 approved an exception, 1 said it is still valid\./);
  const shared = draftReplacement({ decision, item: { ...base, options: ['Whisper', 'Whisper'] }, nextNumber: 12, today: '2026-12-18' });
  assert.match(shared, /^Chosen: Whisper$/m);
  assert.match(shared, /^Date: 2026-12-18$/m);
});

// ---- 5. validate_decision ----
const GOOD = `Title: DEC-12: Mobile app framework
Status: ACTIVE
Owner: Agrim Sharma
Date: 2026-12-18
Component: Mobile app
Scope: iOS and Android client
Chosen: React Native
Rejected options:
- Flutter (no Dart experience on the team)
Context: We share TypeScript with the web app.`;

test('validate_decision: a complete draft is ok and returns the parsed fields', () => {
  const r = validateDecisionText(GOOD);
  assert.equal(r.ok, true);
  assert.equal(r.fields.id, 'DEC-12');
  assert.deepEqual(r.fields.rejected, [{ name: 'Flutter', reason: 'no Dart experience on the team' }]);
  assert.match(r.nextStep, /label "decision"\. Nothing has been published\./);
});

test('validate_decision: a missing title is explained in plain English', () => {
  const r = validateDecisionText(GOOD.replace(/^Title:.*\n/, ''));
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ['The title is missing or wrong. Add a line "Title: DEC-<number>: <short title>".']);
});

test('validate_decision: missing rejected options, owner and date are each named; nothing is guessed', () => {
  const r = validateDecisionText(GOOD.replace(/Rejected options:\n.*\n/, '').replace(/^Owner:.*\n/m, '').replace(/^Date:.*\n/m, ''));
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 3);
  assert.match(r.problems.join('\n'), /No rejected options are listed/);
  assert.match(r.problems.join('\n'), /The owner is missing\. Add "Owner: <name>" \(ask the author; do not guess\)/);
  assert.match(r.problems.join('\n'), /The date is missing/);
  const bad = validateDecisionText('Just some notes');
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.every((p) => !/^Title must|^Component is|^Chosen is/.test(p)), 'raw parser messages are rewritten');
});

test('validate_decision: returns the next free number (highest + 1) and flags an id already in use', () => {
  const ids = ['DEC-1', 'DEC-3', 'DEC-12'];
  const ok = validateDecisionText(GOOD.replace('DEC-12:', 'DEC-13:'), ids);
  assert.equal(ok.ok, true);
  assert.equal(ok.nextNumber, 'DEC-13');
  const dup = validateDecisionText(GOOD.replace('DEC-12:', 'DEC-1:'), ids);
  assert.equal(dup.ok, false);
  assert.deepEqual(dup.problems, ['DEC-1 is already in use. Use DEC-13 instead.']);
  assert.equal(dup.nextNumber, 'DEC-13');
  assert.equal(validateDecisionText(GOOD, []).nextNumber, 'DEC-1', 'empty index starts at DEC-1');
});

test('the agent prompt: summary first, validate_decision flow, never claims to publish, new starter', async () => {
  const { readFileSync } = await import('node:fs');
  const m = readFileSync(new URL('../forge-app/manifest.yml', import.meta.url), 'utf8');
  assert.match(m, /open your answer with that sentence unchanged/);
  assert.match(m, /call validate_decision, and number the draft/);
  assert.match(m, /nextNumber it returns, never a number you chose/);
  assert.match(m, /inside a code block.*blank line before Context.*Checked by Decision Guard: ready to publish/);
  assert.match(m, /Never say it was published, because you cannot publish/);
  assert.match(m, /Never invent options, reasons, owners or dates/);
  assert.match(m, /- Turn this meeting note into a decision/);
  assert.match(m, /key: validate-decision\n\s+name: validate_decision\n\s+function: validate-decision-fn\n\s+actionVerb: GET/);
});

// ---- index page overview ----
import { overview, signalOf, checklist, visibleMarks } from '../src/check/overview.js';
const rec = (n, over = {}) => ({ pageId: `p${n}`, title: `DEC-${n}: t${n}`, url: `https://x/${n}`, status: 'ok', indexedAt: 1, decision: { id: `DEC-${n}`, title: `t${n}`, status: 'ACTIVE', owner: 'Ann' }, ...over });
const recs = [rec(1), rec(2), rec(3, { decision: { id: 'DEC-3', title: 't3', status: 'SUPERSEDED', owner: 'Bo' } }), rec(4, { status: 'malformed', error: 'Chosen is missing', decision: undefined })];
const audit4 = [aud('V-1', 'DEC-1', 1), aud('V-2', 'DEC-1', 2), aud('V-3', 'DEC-2', 3), aud('V-4', 'DEC-3', 4), aud('V-5', 'DEC-1', 45), aud('V-6', 'DEC-2', 1, { classification: 'NO_MATCH' }), aud('V-7', 'DEC-2', 1, { classification: 'ALREADY_DECIDED' })];
const at1 = now - 86400000;
const rvs = [{ key: 'review:V-1:DEC-1', choice: 'outdated', at: at1 }, { key: 'review:V-2:DEC-1', choice: 'outdated', at: at1 }, { key: 'review:V-3:DEC-2', choice: 'followed', at: at1 }, { key: 'review:V-4:DEC-3', choice: 'exception', at: at1 }];
const all = new Set(['p1', 'p2', 'p3', 'p4']);

test('overview: signal rules', () => {
  assert.equal(signalOf(5, 2), 'Revisit');
  assert.equal(signalOf(1, 1), 'Watch');
  assert.equal(signalOf(3, 0), 'Watch');
  assert.equal(signalOf(0, 1), null);
});

test('overview: insight headline names the decisions that need attention, or says none are under pressure', () => {
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now });
  assert.equal(o.insight.tone, 'warning');
  assert.equal(o.insight.title, '1 decision needs attention');
  assert.deepEqual(o.insight.lines, [{ id: 'DEC-1', text: "DEC-1 t1: challenged 2 times this month, 2 of 2 reviewers say it's outdated." }]);
  const calm = overview({ records: recs, visibleIds: all, audit: audit4, reviews: [], now });
  assert.deepEqual([calm.insight.tone, calm.insight.title, calm.insight.lines], ['success', 'No decisions are under pressure right now.', []]);
});

test('overview: health rows (coverage, decisions tracked, conflicts) and donut data add up to the alerts', () => {
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now });
  const h = o.health;
  assert.deepEqual([h.coverage.value, h.coverage.context, h.coverage.ratio], ['80%', '4 of 5 alerts', 0.8]);
  assert.deepEqual([h.decisions.value, h.decisions.context], ['3', '2 active']);
  assert.deepEqual([h.conflicts.value, h.conflicts.context], ['4', '1 reminder']);
  assert.deepEqual(h.donut, [{ label: 'Outdated', value: 2 }, { label: 'Still valid', value: 1 }, { label: 'Approved exception', value: 1 }, { label: 'Not reviewed', value: 1 }]);
  assert.equal(h.donut.reduce((a, d) => a + d.value, 0), h.alerts);
  const none = overview({ records: recs, visibleIds: all, audit: [], reviews: [], now });
  assert.deepEqual([none.health.coverage.value, none.health.coverage.context, none.health.alerts], ['0%', 'no alerts yet', 0]);
});

test('overview: reviews use the same 30-day window as conflicts', () => {
  const old = rvs.map((r) => ({ ...r, at: now - 45 * 86400000 }));
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: old, now });
  assert.equal(o.health.coverage.value, '0%');
  assert.equal(o.health.donut.find((d) => d.label === 'Not reviewed').value, 5);
  assert.equal(o.insight.tone, 'success', 'old reviews no longer say anything is outdated');
});

test('overview: a decision with outdated reviews but no new conflicts never reads "challenged 0 times"', () => {
  const o = overview({ records: recs, visibleIds: all, audit: [], reviews: rvs, now });
  const p = o.pressure.find((x) => x.id === 'DEC-1');
  assert.equal(p.sentence, "DEC-1 t1: 2 reviewers say it's outdated (no new conflicts this month).");
  assert.equal(p.signal, 'Revisit');
});

test('checklist: each step is detected from real data; progress and placement', () => {
  const start = checklist({ decisions: 0, alertSeen: false, reviewed: false, agentUsed: false });
  assert.equal(start.progress, '1 of 5 done');
  assert.equal(start.showAtTop, true);
  assert.deepEqual(start.steps.map((x) => x.done), [true, false, false, false, false]);
  assert.equal(start.steps[1].title, 'Add your first decision');
  assert.equal(start.steps[1].howTemplate, true);
  assert.equal(start.steps[4].optional, true);
  const mid = checklist({ decisions: 12, alertSeen: true, reviewed: false, agentUsed: false });
  assert.equal(mid.progress, '3 of 5 done');
  assert.equal(mid.showAtTop, false);
  assert.equal(mid.steps[1].title, 'Decisions found (12)');
  assert.equal(mid.steps[1].howTemplate, false);
  assert.equal(checklist({ decisions: 1, alertSeen: true, reviewed: true, agentUsed: true }).progress, '5 of 5 done');
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now, agentUsed: true });
  assert.equal(o.checklist.progress, '5 of 5 done');
  assert.equal(overview({ records: [], visibleIds: new Set(), audit: [], reviews: [], now }).checklist.progress, '1 of 5 done');
});

test('overview: under-pressure rows carry outcomes and signal; Watch rows have no draft signal; order is Revisit first', () => {
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now });
  assert.deepEqual(o.pressure.map((p) => [p.id, p.signal, p.conflicts]), [['DEC-1', 'Revisit', 2], ['DEC-2', 'Watch', 1], ['DEC-3', 'Watch', 1]]);
  assert.equal(o.pressure[0].outcomes, '2 outdated');
  assert.equal(o.pressure[1].outcomes, '1 still valid');
  assert.deepEqual(o.pressure[0].reviews, { outdated: 2, exception: 0, followed: 0, notReviewed: 0 });
});

test('overview: all-decisions rows sorted by conflicts then title, sentence-case status, malformed shows its reason', () => {
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now });
  assert.deepEqual(o.rows.map((r) => [r.pageId, r.statusLabel, r.conflicts, r.reminders]), [['p1', 'Active', 2, 0], ['p2', 'Active', 1, 1], ['p3', 'Superseded', 1, 0], ['p4', 'Needs fixing', null, null]]);
  assert.equal(o.rows[3].error, 'Chosen is missing');
});

test('overview: a decision page the viewer cannot open contributes no row, alert, review, signal or headline; a failed search shows nothing', () => {
  const o = overview({ records: recs, visibleIds: new Set(['p2', 'p3']), audit: audit4, reviews: rvs, now });
  assert.deepEqual(o.rows.map((x) => x.pageId), ['p2', 'p3']);
  assert.deepEqual(o.pressure.map((x) => x.id), ['DEC-2', 'DEC-3']);
  assert.equal(o.insight.tone, 'success');
  assert.deepEqual([o.health.conflicts.value, o.health.conflicts.context], ['2', '1 reminder']);
  const none = overview({ records: recs, visibleIds: null, audit: audit4, reviews: rvs, now });
  assert.deepEqual([none.rows, none.pressure, none.insight.lines], [[], [], []]);
  assert.equal(none.health.alerts, 0);
});

test('overview: eight-week trend counts conflicts per week, oldest first, and respects the viewer filter', () => {
  const a = [aud('V-1', 'DEC-1', 1), aud('V-2', 'DEC-1', 2), aud('V-3', 'DEC-2', 9), aud('V-4', 'DEC-3', 20), aud('V-5', 'DEC-1', 70), aud('V-6', 'DEC-2', 1, { classification: 'ALREADY_DECIDED' })];
  const o = overview({ records: recs, visibleIds: all, audit: a, reviews: [], now });
  assert.deepEqual(o.trend, [0, 0, 0, 0, 0, 1, 1, 2]);
  assert.equal(o.trend.length, 8);
  const hidden = overview({ records: recs, visibleIds: new Set(['p2']), audit: a, reviews: [], now });
  assert.deepEqual(hidden.trend, [0, 0, 0, 0, 0, 0, 1, 0]);
});

test('overview: recent activity is newest first, at most 6, plain sentences, permission filtered', () => {
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now });
  assert.equal(o.activity.length, 6);
  assert.ok(o.activity.every((x, i, arr) => i === 0 || arr[i - 1].at >= x.at));
  assert.ok(o.activity.some((x) => x.text === 'V-2 reviewed against DEC-1: Decision looks outdated'));
  assert.ok(o.activity.some((x) => x.text === 'V-7 reopens DEC-2, which was already decided'));
  assert.ok(o.activity.every((x) => !/CONTRADICTS|ALREADY_DECIDED|_/.test(x.text.replace(/V-\d/g, ''))));
  const only2 = overview({ records: recs, visibleIds: new Set(['p2']), audit: audit4, reviews: rvs, now });
  assert.ok(only2.activity.every((x) => /DEC-2/.test(x.text)));
  assert.deepEqual(overview({ records: recs, visibleIds: null, audit: audit4, reviews: rvs, now }).activity, []);
});

test('overview: each decision carries one mark per ticket with its key, age and verdict', () => {
  const o = overview({ records: recs, visibleIds: all, audit: audit4, reviews: rvs, now });
  const dec1 = o.pressure.find((p) => p.id === 'DEC-1');
  assert.deepEqual(dec1.marks, [{ key: 'V-1', daysAgo: 1, verdict: 'outdated' }, { key: 'V-2', daysAgo: 2, verdict: 'outdated' }]);
  const dec2 = o.pressure.find((p) => p.id === 'DEC-2');
  assert.deepEqual(dec2.marks, [{ key: 'V-3', daysAgo: 3, verdict: 'followed' }]);
  const unreviewed = overview({ records: recs, visibleIds: all, audit: audit4, reviews: [], now }).pressure.find((p) => p.id === 'DEC-3');
  assert.deepEqual(unreviewed.marks, [{ key: 'V-4', daysAgo: 4, verdict: null }]);
  const reviewOnly = overview({ records: recs, visibleIds: all, audit: [], reviews: rvs, now }).pressure.find((p) => p.id === 'DEC-1');
  assert.deepEqual(reviewOnly.marks.map((m) => m.key), ['V-1', 'V-2']);
});

test('draft: blank line before Context, and the draft parses back with Context as its own field', async () => {
  const { parseDecision } = await import('../src/matcher/index.js');
  const decision = seedDecisions()[0];
  const text = draftReplacement({ decision, item: { challenges: 2, tickets: ['VOX-1', 'VOX-2'], options: [], reviews: { followed: 0, exception: 0, outdated: 2 } }, nextNumber: 12, today: '2026-12-19' });
  assert.match(text, /\)\n\nContext: /, 'blank line between the last rejected option and Context');
  const parsed = parseDecision(text);
  assert.equal(parsed.ok, true, parsed.reason);
  assert.match(parsed.decision.context, /^DEC-\d+ was challenged 2 times in 30 days by VOX-1, VOX-2\./);
  assert.equal(parsed.decision.rejected.length, 1);
  assert.ok(!/Context:/.test(parsed.decision.rejected[0].reason || ''), 'Context is not swallowed by the last bullet');
});

test('ticket chips: only tickets the viewer can see are kept; no search result means none', () => {
  const marks = [{ key: 'VOX-1' }, { key: 'SEC-9' }, { key: 'VOX-3' }];
  assert.deepEqual(visibleMarks(marks, new Set(['VOX-1', 'VOX-3'])).map((m) => m.key), ['VOX-1', 'VOX-3']);
  assert.deepEqual(visibleMarks(marks, new Set()), []);
  assert.deepEqual(visibleMarks(marks, null), []);
});

test('agent checks: draft Context counts them instead of showing their ids', () => {
  const decision = seedDecisions()[0];
  const item = (tickets, agentChecks = 0) => ({ challenges: tickets.length + agentChecks, tickets, agentChecks, options: [], reviews: { followed: 0, exception: 0, outdated: 2 } });
  const one = draftReplacement({ decision, item: item(['VOX-1', 'mcp:30dadbe83ae1']), nextNumber: 12, today: '2026-12-19' });
  assert.match(one, /by VOX-1 and a Rovo or coding-agent check\./);
  assert.ok(!/mcp:/.test(one), 'no raw id');
  const many = draftReplacement({ decision, item: item(['mcp:a1', 'mcp:b2', 'mcp:c3']), nextNumber: 12, today: '2026-12-19' });
  assert.match(many, /by 3 Rovo or coding-agent checks\./);
  const viaCount = draftReplacement({ decision, item: item(['VOX-2'], 2), nextNumber: 12, today: '2026-12-19' });
  assert.match(viaCount, /by VOX-2 and 2 Rovo or coding-agent checks\./);
});

test('agent checks: counted as challenges, but not in Not reviewed, review coverage or chips', () => {
  const a = [aud('V-1', 'DEC-1', 1), aud('mcp:aaa111', 'DEC-1', 2), aud('mcp:bbb222', 'DEC-1', 3), aud('V-2', 'DEC-2', 1, { classification: 'ALREADY_DECIDED' }), aud('mcp:ccc333', 'DEC-2', 1, { classification: 'ALREADY_DECIDED' })];
  const r = [{ key: 'review:V-1:DEC-1', choice: 'outdated', at: at1 }];
  const o = overview({ records: recs, visibleIds: all, audit: a, reviews: r, now });
  const dec1 = o.pressure.find((p) => p.id === 'DEC-1');
  assert.equal(dec1.conflicts, 3, 'challenged 3 times still counts agent checks');
  assert.equal(dec1.agentChecks, 2);
  assert.deepEqual(dec1.reviews, { outdated: 1, exception: 0, followed: 0, notReviewed: 0 }, 'agent checks are not "not reviewed"');
  assert.deepEqual(dec1.marks.map((m) => m.key), ['V-1'], 'no chip for an agent check');
  assert.equal(o.health.alerts, 5);
  assert.equal(o.health.reviewable, 2);
  assert.deepEqual([o.health.coverage.value, o.health.coverage.context], ['50%', '1 of 2 alerts']);
  assert.deepEqual(o.health.donut.find((d) => d.label === 'Not reviewed'), { label: 'Not reviewed', value: 1 });
  assert.equal(o.health.donut.reduce((x, d) => x + d.value, 0), o.health.reviewable);
});
