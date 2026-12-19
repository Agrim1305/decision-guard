// test_claims: numbers quoted in README.md must match the evidence files. Fails on drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
// The README quotes a summary; the full figures live in the docs it links to. All are checked.
const readme = ['README.md', 'docs/EVALUATION.md', 'docs/SECURITY.md', 'docs/USAGE.md', 'ARCHITECTURE.md'].map(read).join('\n');
const log = read('eval/HOLDOUT_LOG.md');
const results = read('eval/RESULTS.md');

// "| alert precision | 0.91 (10 of 11) |" -> "0.91 (10 of 11)"
const metric = (text, name) => text.match(new RegExp(`\\|\\s*${name}\\s*\\|\\s*([^|]+?)\\s*\\|`))?.[1];

// First holdout run only: the first "## " section of the log.
const run1 = log.split(/\n## /)[1];

// One README row per set, found by its label.
const rowFor = (label) => readme.split('\n').find((l) => l.startsWith(`| ${label}`))
  ?.match(/\|\s*(0\.\d\d \(\d+ of \d+\))\s*\|\s*(0\.\d\d \(\d+ of \d+\))\s*\|\s*(0\.\d\d \(\d+ of \d+\))\s*\|\s*([\d.]+)\s*\|\s*$/);

test('README holdout run 1 row equals the first holdout run in HOLDOUT_LOG.md', () => {
  const row = rowFor('Holdout run 1');
  assert.ok(row, 'README holdout run 1 row not found');
  const [, precision, recall, fpr, recall3] = row;
  assert.equal(precision, metric(run1, 'alert precision'));
  assert.equal(recall, metric(run1, 'alert recall'));
  assert.equal(fpr, metric(run1, 'false-positive rate on no-conflict tickets'));
  assert.equal(recall3, metric(run1, 'retrieval recall@3'));
});

test('README blind row equals the blind run in HOLDOUT_LOG.md and the counts in eval/blind.json; the adjusted figure is stated as secondary', () => {
  const blindRun = log.split(/\n## /).find((sec) => sec.startsWith('Blind run 1'));
  assert.ok(blindRun, 'blind run section not found in HOLDOUT_LOG.md');
  const row = rowFor('Blind set');
  assert.ok(row, 'README blind row not found');
  const [, precision, recall, fpr, recall3] = row;
  const raised = metric(blindRun, 'alerts raised');
  assert.equal(precision, `${metric(blindRun, 'alert precision')} (${metric(blindRun, 'correct alerts \\(right class and right decision\\)')} of ${raised})`);
  assert.equal(recall, metric(blindRun, 'alert recall'));
  assert.equal(fpr, metric(blindRun, 'false-positive rate on no-conflict tickets, FP / \\(FP \\+ TN\\)'));
  assert.equal(recall3, metric(blindRun, 'retrieval recall@3'));
  // denominators come from the blind set itself
  const t = JSON.parse(read('eval/blind.json')).tickets;
  const conflicts = t.filter((x) => x.expected !== 'NONE').length;
  assert.match(recall, new RegExp(`of ${conflicts}\\)$`));
  assert.match(fpr, new RegExp(`of ${t.length - conflicts}\\)$`));
  // the raw numbers are the headline; the adjusted ones are logged and labelled secondary
  const adjusted = 'adjusted for the disputed label: precision 9/10, recall 9/15';
  assert.ok(blindRun.toLowerCase().includes(adjusted), 'adjudication missing from the log');
  assert.ok(readme.includes('Adjusted for the disputed label: precision 9/10, recall 9/15'));
  assert.match(readme, /This is secondary; the raw fractions above are the headline/);
  assert.ok(readme.includes('The blind set is now spent'));
});

test('README latency claim ("under 0.1 ms") holds in RESULTS.md', () => {
  assert.match(readme, /under 0\.1 ms at p50 and p95/);
  const [p50, p95] = results.match(/\|\s*([\d.]+) ms\s*\|\s*([\d.]+) ms\s*\|/).slice(1).map(Number);
  assert.ok(p50 < 0.1 && p95 < 0.1, `p50 ${p50}, p95 ${p95}`);
});

test('README ticket counts match the eval sets', () => {
  const dev = JSON.parse(read('eval/dev.json')).tickets.length;
  const hold = JSON.parse(read('eval/holdout.json')).tickets.length;
  assert.ok(readme.includes(`${dev + hold} labelled tickets (${dev} dev, ${hold} holdout)`), 'README ticket counts are out of date');
});

// ---- evaluation figures: README fractions must equal what holdout run 1 and the holdout file say ----
test('README confusion table (TP/FP/FN/TN, precision, recall, FPR) is derived from run 1 and eval/holdout.json', () => {
  const row = readme.match(/\|\s*TP\s*\|[^\n]*\n\|[-| ]+\n\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+\/\d+)\s*\|\s*(\d+\/\d+)\s*\|\s*(\d+\/\d+)\s*\|/);
  assert.ok(row, 'README TP/FP/FN/TN table not found');
  const [, tp, fp, fn, tn, precision, recall, fpr] = row;

  const tickets = JSON.parse(read('eval/holdout.json')).tickets;
  const conflicts = tickets.filter((t) => t.expected !== 'NONE').length;
  const none = tickets.length - conflicts;
  const raised = Number(metric(run1, 'alerts raised'));
  const correct = Number(metric(run1, 'alert precision').match(/\((\d+) of (\d+)\)/)[1]);
  assert.equal(Number(metric(run1, 'alert precision').match(/\((\d+) of (\d+)\)/)[2]), raised, 'run 1 precision denominator is the alerts raised');

  assert.equal(Number(tp), correct);
  assert.equal(Number(fp), raised - correct);
  assert.equal(Number(fn), conflicts - correct);
  assert.equal(Number(tn), none - (raised - correct));
  assert.equal(precision, `${tp}/${raised}`);
  assert.equal(recall, `${tp}/${conflicts}`);
  assert.equal(fpr, `${fp}/${none}`);
  // The same figures as the log states them.
  assert.equal(metric(run1, 'alert recall'), `0.77 (${tp} of ${conflicts})`);
  assert.equal(metric(run1, 'false-positive rate on no-conflict tickets'), `0.14 (${fp} of ${none})`);
  assert.ok(readme.includes(`${conflicts} of the ${tickets.length} holdout tickets are real conflicts, ${none} are not`));
  assert.ok(readme.includes(`${fn} of ${conflicts} holdout conflicts were missed`));
});

// ---- benchmark figures: README quotes only what eval/bench-results.json says, and BENCHMARK.md is that json rendered ----
test('README benchmark figures match eval/bench-results.json (counts exactly, timings within 20%); BENCHMARK.md is exactly its rendering', async () => {
  const { render, LIMITS } = await import('../eval/bench.js');
  const data = JSON.parse(read('eval/bench-results.json'));
  assert.equal(read('eval/BENCHMARK.md'), render(data), 'BENCHMARK.md and bench-results.json are written together by npm run bench; do not edit either by hand');

  const big = data.rows.at(-1);
  const warm = data.after.warm.at(-1);
  const rb = data.after.rebuild.at(-1);
  const num = (re) => { const m = readme.match(re); assert.ok(m, `README does not match ${re}`); return Number(m[1].replace(/,/g, '')); };
  const near = (claimed, actual, label) => assert.ok(Math.abs(claimed - actual) <= 0.2 * actual, `${label}: README says ${claimed}, bench-results.json says ${actual} (tolerance 20%)`);

  // timings and sizes: rounded in the README, within 20% of the committed results
  near(num(/building the engine takes about ([\d,]+) ms/), big.buildMs, 'engine build ms');
  near(num(/a `check_change` about ([\d.,]+) ms at p95/), big.check.p95, 'check p95 ms');
  near(num(/heap is about ([\d,]+) MB/), big.heapTotalMB, 'heap MB');
  near(num(/200 round trips, about ([\d,]+) s/), big.coldLoadP50S, 'cold load s');
  near(num(/reached at about ([\d,]+) decisions/), data.breaks.coldLoadUiDecisions, 'UI break point');
  near(num(/Memory \(256 MB configured\) is reached at about ([\d,]+) decisions/), data.breaks.memoryDecisions, 'memory break point');
  near(num(/takes about ([\d.]+) hours across/), rb.firstBuild.seconds / 3600, 'first build hours');

  // counts are deterministic, so they must match exactly
  assert.equal(num(/(\d+) round trips/), big.pages);
  assert.equal(num(/costs (\d+) KVS calls at any size/), warm.hit.calls);
  assert.equal(num(/down from ([\d,]+) at 10,000 decisions/), warm.beforeHitCalls);
  assert.equal(num(/a miss with the engine already held costs (\d+)/), warm.warmMiss.calls);
  assert.equal(num(/a first build of ([\d,]+) pages/), rb.n);
  assert.equal(num(/pages takes about [\d.]+ hours across (\d+) invocations/), rb.firstBuild.invocations);
  assert.equal(num(/an unchanged run fetches (\d+) page bodies/), rb.unchanged.bodies);
  assert.equal(num(/one edited page fetches (\d+)/), rb.oneEdit.bodies);
  assert.equal(num(/On ([\d,]+) synthetic decisions/), big.n);
  assert.ok(readme.includes(`against a ${LIMITS.uiSeconds} s UI limit`));
  assert.match(read('eval/BENCHMARK.md'), /\*\*The decisions in this benchmark are synthetic\.\*\*/);
});

// ---- configuration the README states in words ----
test('README statements about configuration match the code', async () => {
  const manifest = read('forge-app/manifest.yml');
  assert.match(manifest, /memoryMB:\s*256\b/);                       // "256 MB configured"
  assert.match(manifest, /interval:\s*hour\b/);                      // "hourly reconcile"
  assert.match(read('forge-app/src/mcp.js'), /MAX_CHARS = 4000\b/);  // "capped at 4000 characters"
  const { RETRIEVAL } = await import('../src/matcher/config.js');
  assert.equal(RETRIEVAL.topK, 3);                                   // "retrieves the top 3 candidate decisions"
  assert.match(readme, /retrieves the top 3 candidate decisions/);
  assert.match(readme, /capped at 4000 characters|Tool input is capped at 4000 characters/);
  assert.match(readme, /Memory \(256 MB configured\)/);
});
