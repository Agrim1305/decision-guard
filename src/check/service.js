// The check flow with its dependencies injected, so cache + permission + sample behaviour is
// tested without Forge. forge-app/src/lib/check.js supplies the real deps (KVS, Jira, Confluence).
//
// deps: kv{get,set}, readState() -> { gen, sample }, index(state) -> the built index (see makeIndexCache),
//       fetchText(), canOpenPage(pageId), writeAudit(key, receipt), recentAudit(), ensureIndexed(), now(), onCache?(bool)
import { createHash } from 'node:crypto';
import { buildEngine, MATCHER_VERSION, sanitize } from '../matcher/index.js';
import { present, statusFor, forAgent, revealsDecision, ADVISORY } from './present.js';
import { driftNote } from './drift.js';
import { withOriginalTerms } from './terms.js';
import { sampleDecisions, SAMPLE_BANNER } from '../sample/index.js';
import { summarize } from './summary.js';
import { describeSync, syncOrBackfill, indexingLine } from './freshness.js';
import { REBUILD_STALE_MS } from '../indexer/record.js';

// Bump RECEIPT_VERSION whenever receipt logic or its shape changes (anything that makes an old cached
// answer wrong), so entries written by older code are never reused. MATCHER_VERSION covers the engine only.
export const RECEIPT_VERSION = 6; // 6: plain-English summary on the receipt view; 5: sample-mode wording says sample decision; 4: the cached entry carries the decision's page id; 3: sample links point to seed files
// One meta key holds what a cache hit needs: { gen, sample }. gen changes on every index write;
// sample says whether answers come from the bundled samples (no real decisions) or the real index.
export const INDEX_KEY = 'meta:index';
export const REBUILD_KEY = 'meta:rebuild';
export const SYNC_KEY = 'meta:sync';
const sha = (s) => createHash('sha256').update(s).digest('hex');

// Real decisions win outright. Samples are used only when there is nothing real to check against;
// malformed pages and pages with no stored decision do not count as real.
const realDecisions = (records) => records.filter((r) => (r.status === 'ok' || r.status === 'failed') && r.decision).map((r) => r.decision);

export function pickDecisions(records) {
  const real = realDecisions(records);
  return real.length ? { decisions: real, sample: false } : { decisions: sampleDecisions(), sample: true };
}

const sampleStatus = (status) => ({ ...status, value: { ...status.value, label: `${status.value.label} (sample)` } });

// Fails closed: no page, or any error, means "cannot open".
async function canOpen(deps, pageId) {
  if (!pageId) return false;
  try { return !!(await deps.canOpenPage(pageId)); } catch { return false; }
}

// The built engine is kept across warm invocations (module scope in the Forge glue) and rebuilt only
// when the index generation or mode changes, or on a cold start. A check then costs one meta read, not
// one read per 50 decisions plus an engine build. The engine holds decision text only; evidence is still
// gated per viewer in viewOf.
export function makeIndexCache({ listRecords }) {
  let held = null;
  return async function load(state) {
    const id = `${state.gen}|${state.sample ? 's' : 'r'}`;
    if (held?.id === id) return held;
    const records = await listRecords();
    const { decisions, sample } = pickDecisions(records);
    held = {
      id, gen: state.gen, sample, decisions, engine: buildEngine(decisions),
      pageIds: new Map(records.filter((r) => r.decision).map((r) => [r.decision.id, r.pageId])),
    };
    return held;
  };
}

// Cache key: everything an answer depends on. Matcher and receipt versions, sample vs real mode,
// the index generation (bumped on every index write) and the ticket text.
export const cacheHash = ({ gen, sample, text, receiptVersion = RECEIPT_VERSION }) =>
  sha(`${MATCHER_VERSION}|${receiptVersion}|${sample ? 'sample' : 'real'}|${gen || 0}|${text}`);

export async function checkIssue(deps, { issueId, issueKey }) {
  const [text, state] = await Promise.all([deps.fetchText(), deps.readState()]);
  const hash = cacheHash({ gen: state.gen, sample: state.sample, text });
  const key = `check:${issueId}`;
  const cached = await deps.kv.get(key);
  deps.onCache?.(cached?.hash === hash);
  // A hit reads the state and the cache entry and nothing else: no records, no engine.
  if (cached?.hash === hash) return { receipt: cached.receipt, sample: !!cached.sample, pageId: cached.pageId ?? null, cached: true };

  await deps.ensureIndexed(); // a full index must complete at least once, whatever answers meanwhile
  const idx = await deps.index(state);
  const receipt = withOriginalTerms(idx.engine.checkChange(text), text);
  const pageId = receipt.decision ? idx.pageIds.get(receipt.decision.id) ?? null : null;
  await deps.kv.set(key, { hash, receipt, sample: idx.sample, pageId, at: deps.now() }, { ttl: { unit: 'DAYS', value: 30 } });
  if (!idx.sample) await deps.writeAudit(issueKey, receipt); // samples must not feed the drift signal
  return { receipt, sample: idx.sample, pageId, cached: false };
}

// What the current viewer may see. Evidence is never part of the cache's output: the permission
// check runs on every view, as that user, even on a cache hit. Sample decisions are public text
// shipped with the app and have no page to open.
export async function viewOf(deps, { receipt, sample, pageId }) {
  if (sample) return withSummary({ ...present(receipt, true, null), status: sampleStatus(statusFor(receipt)), sample: true, banner: SAMPLE_BANNER }, true);
  const canSee = revealsDecision(receipt) ? await canOpen(deps, pageId) : true;
  const drift = canSee && receipt.decision ? driftNote(receipt.decision.id, await deps.recentAudit()) : null;
  return withSummary(present(receipt, canSee, drift), false);
}

// The one-sentence plain-English version of an alert, for the panel, the MCP tools and the Rovo action alike.
const withSummary = (view, sample) => (view.state === 'review' ? { ...view, summary: summarize(view, sample) } : view);

export async function panelView(deps, args) {
  const [view, sync, rebuild] = await Promise.all([
    checkIssue(deps, args).then((r) => viewOf(deps, r)), deps.kv.get(SYNC_KEY), deps.kv.get(REBUILD_KEY)]);
  const out = { ...view, freshness: indexingLine(rebuild?.run, deps.now(), REBUILD_STALE_MS) || describeSync(syncOrBackfill(sync, rebuild), deps.now()) };
  // A reviewed alert collapses; its lozenge says Reviewed. Samples are never reviewed (they are not the team's decisions).
  if (out.state === 'review' && !out.sample && deps.reviewFor) {
    const review = await deps.reviewFor(args.issueKey, out.decision.id);
    if (review) return { ...out, review, status: REVIEWED };
  }
  return out;
}

const REVIEWED = { type: 'lozenge', value: { label: 'Reviewed', type: 'default' } };

// Lozenge: no user, so only the class is shown, never a decision.
export async function lozenge(deps, args) {
  const r = await checkIssue(deps, args);
  if (r.sample) return sampleStatus(statusFor(r.receipt));
  if (r.receipt.alert && r.receipt.decision && deps.reviewFor && await deps.reviewFor(args.issueKey, r.receipt.decision.id)) return REVIEWED;
  return statusFor(r.receipt);
}

// MCP / Rovo: free text, no cache. Same engine, permission rule and audit as the panel.
export async function agentCheck(deps, text) {
  const state = await deps.readState();
  await deps.ensureIndexed();
  const idx = await deps.index(state);
  const receipt = withOriginalTerms(idx.engine.checkChange(text), text);
  if (!idx.sample) await deps.writeAudit(`mcp:${sha(text).slice(0, 12)}`, receipt);
  const pageId = receipt.decision ? idx.pageIds.get(receipt.decision.id) ?? null : null;
  return forAgent(await viewOf(deps, { receipt, sample: idx.sample, pageId }));
}

// MCP / Rovo: top 3 decisions the caller can open. Every ranked hit is checked and the first 3
// visible ones returned, so a restricted decision neither appears nor shortens the list.
// ponytail: checks up to 50 hits in parallel; page the permission checks if a site has many decisions.
export async function agentSearch(deps, query) {
  const state = await deps.readState();
  await deps.ensureIndexed();
  const idx = await deps.index(state);
  const { sample } = idx;
  const hits = idx.engine.searchDecisions(query, 50);
  const byId = new Map(idx.decisions.map((d) => [d.id, d]));
  const open = sample ? hits.map(() => true) : await Promise.all(hits.map((h) => canOpen(deps, idx.pageIds.get(h.id))));
  const results = hits.filter((_, i) => open[i]).slice(0, 3).map((h) => {
    const d = byId.get(h.id);
    const scope = sanitize(d.scope).text;
    const excludes = (d.excludes || []).map((x) => sanitize(x, 80).text).filter(Boolean);
    return {
      ...h, linkText: `${h.id}: ${sanitize(h.title, 120).text}`, link: d.source?.url || null,
      ...(scope && { scope }), ...(excludes.length && { excludes }), ...(sample && { sample: true }),
    };
  });
  return { results, ...(sample && { sample: true, note: SAMPLE_BANNER }), advisory: ADVISORY };
}
