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
