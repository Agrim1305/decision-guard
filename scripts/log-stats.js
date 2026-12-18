// p50 / p95 of Decision Guard check timings, read from `forge logs`:
//
//   cd forge-app && forge logs -e production --since 1d -n 1000 | node ../scripts/log-stats.js
//   node scripts/log-stats.js saved-logs.txt
//
// Storage and API ms are sums of call durations, so they can exceed total when calls overlap.
import { readFileSync } from 'node:fs';
import { parseLine, summarize } from '../src/check/timing.js';

const input = readFileSync(process.argv[2] || 0, 'utf8');
const entries = input.split('\n').map(parseLine).filter(Boolean);
if (!entries.length) { console.error('No dg.check lines found.'); process.exit(1); }

const f = (x) => (x == null ? '-' : x.toFixed(1)).padStart(7);
console.log('group         checks  hits |  total p50    p95 | storage p50    p95 |   api p50    p95   (ms)');
for (const r of summarize(entries)) {
  console.log(`${r.group.padEnd(12)} ${String(r.n).padStart(7)} ${String(r.hits).padStart(5)} | ${f(r.total.p50)} ${f(r.total.p95)} | ${f(r.storage.p50)} ${f(r.storage.p95)} | ${f(r.api.p50)} ${f(r.api.p95)}`);
}
