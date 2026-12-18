// test_claims: numbers quoted in README.md must match the evidence files. Fails on drift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const readme = read('README.md');
const log = read('eval/HOLDOUT_LOG.md');
const results = read('eval/RESULTS.md');

// "| alert precision | 0.91 (10 of 11) |" -> "0.91 (10 of 11)"
const metric = (text, name) => text.match(new RegExp(`\\|\\s*${name}\\s*\\|\\s*([^|]+?)\\s*\\|`))?.[1];

// First holdout run only: the first "## " section of the log.
const run1 = log.split(/\n## /)[1];

test('README headline row equals the first holdout run in HOLDOUT_LOG.md', () => {
  const row = readme.match(/\|\s*(0\.\d\d \(\d+ of \d+\))\s*\|\s*(0\.\d\d \(\d+ of \d+\))\s*\|\s*(0\.\d\d \(\d+ of \d+\))\s*\|\s*([\d.]+)\s*\|/);
  assert.ok(row, 'README headline table row not found');
  const [, precision, recall, fpr, recall3] = row;
  assert.equal(precision, metric(run1, 'alert precision'));
  assert.equal(recall, metric(run1, 'alert recall'));
  assert.equal(fpr, metric(run1, 'false-positive rate on no-conflict tickets'));
  assert.equal(recall3, metric(run1, 'retrieval recall@3'));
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

// ---- benchmark figures: README quotes only what eval/benchmark.json says, and BENCHMARK.md is that json rendered ----
test('README benchmark figures match eval/benchmark.json, and BENCHMARK.md is exactly its rendering', async () => {
  const { headline, render, LIMITS } = await import('../eval/bench.js');
  const data = JSON.parse(read('eval/benchmark.json'));
  assert.equal(read('eval/BENCHMARK.md'), render(data), 'BENCHMARK.md was edited by hand or is stale: run npm run bench');
  const h = headline(data);
  for (const claim of [
    `On ${h.decisions} synthetic decisions`,
    `building the engine takes ${h.buildMs}`,
    `a \`check_change\` is ${h.checkP95} at p95`,
    `heap is ${h.heapMB}`,
    `${h.roundTrips} round trips, about ${h.coldLoadP50}`,
    `reached at about ${h.breakColdLoadUi} decisions`,
    `Memory (256 MB configured) is reached at about ${h.breakMemory}`,
    `(200 round trips at ${h.decisions} decisions), which breaks the 25 s UI limit at about ${h.breakColdLoadUi} decisions`,
    `costs ${h.hitCalls} KVS calls at any size, down from ${h.beforeHitCalls} at ${h.decisions} decisions`,
    `a miss with the engine already held costs ${h.warmMissCalls}`,
    `a first build of ${h.decisions} pages takes about ${h.firstBuildHours} across ${h.firstBuildInvocations} invocations`,
    `an unchanged run fetches ${h.unchangedBodies} page bodies, and one edited page fetches ${h.editBodies}`,
  ]) assert.ok(readme.includes(claim), `README does not say: "${claim}"`);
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
