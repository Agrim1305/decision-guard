// The check flow with its dependencies injected, so cache + permission + sample behaviour is
// tested without Forge. forge-app/src/lib/check.js supplies the real deps (KVS, Jira, Confluence).
//
// deps: kv{get,set}, listRecords(), fetchText(), canOpenPage(pageId), writeAudit(key, receipt),
//       recentAudit(), ensureIndexed(), now(), onCache?(bool)
import { createHash } from 'node:crypto';
import { buildEngine, MATCHER_VERSION } from '../matcher/index.js';
import { present, statusFor, forAgent, revealsDecision, ADVISORY } from './present.js';
import { driftNote } from './drift.js';
import { withOriginalTerms } from './terms.js';
import { sampleDecisions, SAMPLE_BANNER } from '../sample/index.js';
import { describeSync } from './freshness.js';

export const GEN_KEY = 'meta:gen';
export const SYNC_KEY = 'meta:sync';
const sha = (s) => createHash('sha256').update(s).digest('hex');

// Real decisions win outright. Samples are used only when there is nothing real to check against;
// malformed pages and pages with no stored decision do not count as real.
export function pickDecisions(records) {
  const real = records.filter((r) => (r.status === 'ok' || r.status === 'failed') && r.decision).map((r) => r.decision);
  return real.length ? { decisions: real, sample: false } : { decisions: sampleDecisions(), sample: true };
}

const sampleStatus = (status) => ({ ...status, value: { ...status.value, label: `${status.value.label} (sample)` } });

// Fails closed: no record, or any error, means "cannot open".
async function canOpen(deps, decisionId, records) {
  const rec = records.find((r) => r.decision?.id === decisionId);
  if (!rec) return false;
  try { return !!(await deps.canOpenPage(rec.pageId)); } catch { return false; }
}

// Cached by issue + content hash. The hash covers the matcher version and the index generation
// (bumped on every index write), so a decision change, or the switch between sample and real
// decisions, invalidates old answers.
export async function checkIssue(deps, { issueId, issueKey }) {
  const [text, gen] = await Promise.all([deps.fetchText(), deps.kv.get(GEN_KEY)]);
  const hash = sha(`${MATCHER_VERSION}|${gen || 0}|${text}`);
  const key = `check:${issueId}`;
  const cached = await deps.kv.get(key);
  deps.onCache?.(cached?.hash === hash);
  if (cached?.hash === hash) return { receipt: cached.receipt, sample: !!cached.sample, cached: true };

  const { decisions, sample } = pickDecisions(await deps.listRecords());
  if (sample) await deps.ensureIndexed(); // first run: start the real index while samples answer
  const receipt = withOriginalTerms(buildEngine(decisions).checkChange(text), text);
  await deps.kv.set(key, { hash, receipt, sample, at: deps.now() }, { ttl: { unit: 'DAYS', value: 30 } });
  if (!sample) await deps.writeAudit(issueKey, receipt); // samples must not feed the drift signal
  return { receipt, sample, cached: false };
}

// What the current viewer may see. Evidence is never part of the cache's output: the permission
// check runs on every view, as that user, even on a cache hit. Sample decisions are public text
// shipped with the app and have no page to open.
export async function viewOf(deps, { receipt, sample }) {
  if (sample) return { ...present(receipt, true, null), status: sampleStatus(statusFor(receipt)), sample: true, banner: SAMPLE_BANNER };
  const canSee = revealsDecision(receipt) ? await canOpen(deps, receipt.decision.id, await deps.listRecords()) : true;
  const drift = canSee && receipt.decision ? driftNote(receipt.decision.id, await deps.recentAudit()) : null;
  return present(receipt, canSee, drift);
}

export async function panelView(deps, args) {
  const [view, sync] = await Promise.all([checkIssue(deps, args).then((r) => viewOf(deps, r)), deps.kv.get(SYNC_KEY)]);
  return { ...view, freshness: describeSync(sync, deps.now()) };
}

// Lozenge: no user, so only the class is shown, never a decision.
export async function lozenge(deps, args) {
  const r = await checkIssue(deps, args);
  return r.sample ? sampleStatus(statusFor(r.receipt)) : statusFor(r.receipt);
}

// MCP / Rovo: free text, no cache. Same engine, permission rule and audit as the panel.
export async function agentCheck(deps, text) {
  const { decisions, sample } = pickDecisions(await deps.listRecords());
  if (sample) await deps.ensureIndexed();
  const receipt = withOriginalTerms(buildEngine(decisions).checkChange(text), text);
  if (!sample) await deps.writeAudit(`mcp:${sha(text).slice(0, 12)}`, receipt);
  return forAgent(await viewOf(deps, { receipt, sample }));
}

// MCP / Rovo: top 3 decisions the caller can open. Every ranked hit is checked and the first 3
// visible ones returned, so a restricted decision neither appears nor shortens the list.
// ponytail: checks up to 50 hits in parallel; page the permission checks if a site has many decisions.
export async function agentSearch(deps, query) {
  const records = await deps.listRecords();
  const { decisions, sample } = pickDecisions(records);
  if (sample) await deps.ensureIndexed();
  const hits = buildEngine(decisions).searchDecisions(query, 50);
  const link = new Map(decisions.map((d) => [d.id, d.source?.url || null]));
  const open = sample ? hits.map(() => true) : await Promise.all(hits.map((h) => canOpen(deps, h.id, records)));
  const results = hits.filter((_, i) => open[i]).slice(0, 3).map((h) => ({ ...h, link: link.get(h.id), ...(sample && { sample: true }) }));
  return { results, ...(sample && { sample: true, note: SAMPLE_BANNER }), advisory: ADVISORY };
}
