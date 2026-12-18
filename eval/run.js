// npm run eval            -> dev + holdout, writes eval/RESULTS.md
// npm run eval -- --dev   -> dev only, prints misses (use this while tuning)
// Exit code 1 if dev alert precision < 0.9 (CI regression gate). Holdout is reported, never gated.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDecision, buildEngine, MATCHER_VERSION } from '../src/matcher/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const devOnly = process.argv.includes('--dev');
const blindOnly = process.argv.includes('--blind');
const PRECISION_GATE = 0.9;
const CLASSES = ['CONTRADICTS', 'ALREADY_DECIDED', 'NONE'];

function loadDecisions() {
  const dir = join(root, 'seed/decisions');
  return readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const r = parseDecision(readFileSync(join(dir, f), 'utf8'), { file: f });
    if (!r.ok) throw new Error(`${f}: ${r.reason}`);
    return r.decision;
  });
}

const bucket = (cls) => (cls === 'CONTRADICTS' || cls === 'ALREADY_DECIDED' ? cls : 'NONE');

function evaluate(engine, tickets) {
  const matrix = Object.fromEntries(CLASSES.map((e) => [e, Object.fromEntries(CLASSES.map((p) => [p, 0]))]));
  let alerts = 0; let correctAlerts = 0; let expectedAlerts = 0; let falseAlertsOnNone = 0; let noneCount = 0;
  let recall3Hits = 0; let recall3Total = 0;
  const misses = [];
  for (const t of tickets) {
    const r = engine.checkChange(t.summary);
    const pred = bucket(r.classification);
    matrix[t.expected][pred]++;
    const correct = pred === t.expected && (pred === 'NONE' || r.decision?.id === t.decision);
    if (t.expected !== 'NONE') {
      expectedAlerts++;
      recall3Total++;
      if (r.candidates.slice(0, 3).some((c) => c.id === t.decision)) recall3Hits++;
    } else noneCount++;
    if (r.alert) {
      alerts++;
      if (correct) correctAlerts++;
      if (t.expected === 'NONE') falseAlertsOnNone++;
    }
    if (!correct) {
      misses.push({ id: t.id, summary: t.summary, expected: `${t.expected}${t.decision ? ` ${t.decision}` : ''}`, got: `${r.classification}${r.decision ? ` ${r.decision.id}` : ''}`, rule: r.rule || '-', tags: t.tags.join(', ') });
    }
  }
  const div = (a, b) => (b ? a / b : null);
  return {
    n: tickets.length, matrix, alerts, correctAlerts, expectedAlerts, misses,
    precision: div(correctAlerts, alerts),
    recall: div(correctAlerts, expectedAlerts),
    fpr: div(falseAlertsOnNone, noneCount), falseAlertsOnNone, noneCount,
    recallAt3: div(recall3Hits, recall3Total),
  };
}

function latency(engine, tickets, runs = 1000) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t = tickets[i % tickets.length];
    const s = performance.now();
    engine.checkChange(t.summary);
    times.push(performance.now() - s);
  }
  times.sort((a, b) => a - b);
  const pct = (p) => times[Math.min(times.length - 1, Math.floor((p / 100) * times.length))];
  return { runs, p50: pct(50), p95: pct(95) };
}

const fmt = (x) => (x === null ? 'n/a' : x.toFixed(2));

function table(res) {
  const head = '| expected \\ predicted | CONTRADICTS | ALREADY_DECIDED | NONE |\n|---|---|---|---|';
  const rows = CLASSES.map((e) => `| ${e} | ${CLASSES.map((p) => res.matrix[e][p]).join(' | ')} |`);
  return [head, ...rows].join('\n');
}

function section(name, res) {
  const misses = res.misses.length
    ? res.misses.map((m) => `- **${m.id}** "${m.summary}": expected ${m.expected}, got ${m.got} (rule: ${m.rule}; tags: ${m.tags})`).join('\n')
    : '- None';
  return `## ${name} (${res.n} tickets)

${table(res)}

| metric | value |
|---|---|
| alerts raised | ${res.alerts} |
| correct alerts (right class and right decision) | ${res.correctAlerts} |
| alert precision | ${fmt(res.precision)} |
| alert recall | ${fmt(res.recall)} (${res.correctAlerts} of ${res.expectedAlerts}) |
| false-positive rate on no-conflict tickets, FP / (FP + TN) | ${fmt(res.fpr)} (${res.falseAlertsOnNone} of ${res.noneCount}) |
| retrieval recall@3 | ${fmt(res.recallAt3)} |

Misses:
${misses}
`;
}

const decisions = loadDecisions();
const engine = buildEngine(decisions);
const dev = JSON.parse(readFileSync(join(root, 'eval/dev.json'), 'utf8')).tickets;
const devRes = evaluate(engine, dev);

if (blindOnly) {
  const blind = JSON.parse(readFileSync(join(root, 'eval/blind.json'), 'utf8')).tickets;
  console.log(section('Blind holdout', evaluate(engine, blind)));
} else if (devOnly) {
  console.log(section('Dev', devRes));
} else {
  const holdout = JSON.parse(readFileSync(join(root, 'eval/holdout.json'), 'utf8')).tickets;
  const holdRes = evaluate(engine, holdout);
  const lat = latency(engine, dev.concat(holdout));
  let freeze = 'unknown';
  try { freeze = execSync('git log --diff-filter=A --format=%h -- eval/holdout.json', { cwd: root }).toString().trim().split('\n').pop() || 'unknown'; } catch { /* not a git checkout */ }
  const md = `# Evaluation results

Generated by \`npm run eval\`. Do not edit by hand. Matcher ${MATCHER_VERSION}, ${decisions.length} decision pages (${decisions.filter((d) => d.status === 'ACTIVE').length} active).

**What this is:** a curated regression and adversarial set, not proof of production accuracy. Sixty tickets is small: one ticket moves holdout precision or recall by about 5 to 10 points.

**How the holdout was protected:** \`eval/holdout.json\` was written before any matcher code existed and first committed in \`${freeze}\`. Rules were tuned on the dev set only. The holdout and the rules share an author, so this is not fully blind. See \`eval/BLIND_HOLDOUT_PROMPT.md\` for producing a blind set with a different AI.

**Headline numbers come from the first, untouched holdout run, recorded in \`eval/HOLDOUT_LOG.md\`.** Later holdout runs below are for reference: one holdout error has since been fixed, so this holdout is partly spent.

A ticket counts as correct only if the class **and** the decision ID both match. RELATED and NO_MATCH both count as NONE (no alert).

${section('Holdout (current matcher; reference only, see note)', holdRes)}
${section('Dev (tuned on, optimistic)', devRes)}
## Latency (pure matcher, ${lat.runs} checks, this machine)

| p50 | p95 |
|---|---|
| ${lat.p50.toFixed(3)} ms | ${lat.p95.toFixed(3)} ms |

This excludes Forge, network and Confluence calls.
`;
  writeFileSync(join(root, 'eval/RESULTS.md'), md);
  console.log(md);
}

if (devRes.precision === null || devRes.precision < PRECISION_GATE) {
  console.error(`FAIL: dev alert precision ${fmt(devRes.precision)} is below ${PRECISION_GATE}`);
  process.exit(1);
}
