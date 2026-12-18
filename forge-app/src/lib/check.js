// The check itself: issue text -> engine receipt, cached and audited. Shared by the issue
// context status (dynamicProperties) and the panel resolver, so both show the same answer.
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { createHash } from 'node:crypto';
import { buildEngine, MATCHER_VERSION } from '../../../src/matcher/index.js';
import { issueText } from '../../../src/jira/adf-text.js';
import { present, statusFor, forAgent, ADVISORY } from '../../../src/check/present.js';
import { driftNote } from '../../../src/check/drift.js';
import { withOriginalTerms } from '../../../src/check/terms.js';
import { loadDecisions, listRecords, ensureIndexed, GEN_KEY } from './index-store.js';

const AUDIT_DAYS = 90;

const sha = (s) => createHash('sha256').update(s).digest('hex');

// api is api.asUser() (panel) or api.asApp() (status lozenge, which has no user).
async function fetchIssueText(who, issueKey) {
  const res = await who.requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading ${issueKey}`);
  return issueText((await res.json()).fields);
}

// Returns { receipt } or { indexing: true }. Cached by issue id + content hash. The hash also
// covers the matcher version and the index generation, so editing a decision page or upgrading
// the matcher invalidates old answers instead of serving a stale "no conflict".
export async function getReceipt(who, { issueId, issueKey }) {
  const [text, gen] = await Promise.all([fetchIssueText(who, issueKey), kvs.get(GEN_KEY)]);
  const hash = sha(`${MATCHER_VERSION}|${gen || 0}|${text}`);
  const cacheKey = `check:${issueId}`;
  const cached = await kvs.get(cacheKey);
  if (cached?.hash === hash) return { receipt: cached.receipt, cached: true };

  const decisions = await loadDecisions();
  if (!decisions.length) { await ensureIndexed(); return { indexing: true }; }

  const receipt = withOriginalTerms(buildEngine(decisions).checkChange(text), text);
  await kvs.set(cacheKey, { hash, receipt, at: Date.now() }, { ttl: { unit: 'DAYS', value: 30 } });
  await writeAudit(issueKey, receipt);
  return { receipt, cached: false };
}

// One audit entry per computed check. No ticket text. driftFor() reads decisionId/classification/at.
async function writeAudit(issueKey, receipt) {
  const at = Date.now();
  await kvs.set(`audit:${String(at).padStart(14, '0')}:${issueKey}`, {
    issueKey,
    at,
    classification: receipt.classification,
    decisionId: receipt.decision?.id || null,
    rule: receipt.rule || null,
    candidates: receipt.candidates, // [{ id, score }]
    matcherVersion: receipt.matcherVersion,
  }, { ttl: { unit: 'DAYS', value: AUDIT_DAYS } });
}

// Audit entries from the last 30 days. Keys are audit:<zero-padded ms>:..., so a range query is enough.
async function recentAudit() {
  const since = `audit:${String(Date.now() - 30 * 86400000).padStart(14, '0')}`;
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.between(since, 'audit:~')).limit(100);
    if (cursor) q = q.cursor(cursor);
    const res = await q.getMany();
    out.push(...res.results.map((r) => r.value));
    cursor = res.nextCursor;
  } while (cursor);
  return out;
}
// Only worth reading the log when the receipt names a decision.
const driftOf = async (receipt) => (receipt.decision ? driftNote(receipt.decision.id, await recentAudit()) : null);

// Can this user open the decision page? Fetched AS the user, so Confluence enforces its permissions.
// Fails closed: any error (no user context, no consent, network) means "cannot see".
async function canOpen(decisionId, records) {
  const rec = records.find((r) => r.decision?.id === decisionId);
  if (!rec) return false;
  try {
    return (await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${rec.pageId}`)).ok;
  } catch (e) {
    console.error(`permission check failed for ${decisionId}: ${e.message}`);
    return false;
  }
}
const userCanSee = async (receipt) => canOpen(receipt.decision.id, await listRecords());

// What the panel shows for the current user.
export async function panelView(args) {
  const r = await getReceipt(api.asUser(), args);
  if (r.indexing) return { state: 'indexing' };
  const needsCheck = r.receipt.decision && r.receipt.classification !== 'NO_MATCH';
  const canSee = needsCheck ? await userCanSee(r.receipt) : true;
  return present(r.receipt, canSee, canSee ? await driftOf(r.receipt) : null);
}

// What the lozenge shows. Runs with no user, so it only ever exposes the class, never decision details.
export async function lozengeStatus(args) {
  const r = await getReceipt(api.asApp(), args);
  return r.indexing
    ? { type: 'lozenge', value: { label: 'Indexing', type: 'default' } }
    : statusFor(r.receipt);
}

// MCP / Rovo tool: check free text (no Jira issue) as the calling user. Same engine, same
// permission rule and same audit log as the panel. The audit key is a hash, never the text.
export async function checkChangeText(text) {
  const decisions = await loadDecisions();
  if (!decisions.length) { await ensureIndexed(); return forAgent({ state: 'indexing' }); }
  const receipt = withOriginalTerms(buildEngine(decisions).checkChange(text), text);
  await writeAudit(`mcp:${sha(text).slice(0, 12)}`, receipt);
  const needsCheck = receipt.decision && receipt.classification !== 'NO_MATCH';
  const canSee = needsCheck ? await userCanSee(receipt) : true;
  return forAgent(present(receipt, canSee, canSee ? await driftOf(receipt) : null));
}

// MCP / Rovo tool: top decisions for a query. Results the caller cannot open are dropped, not redacted,
// so the existence of a restricted decision is not revealed here.
export async function searchDecisionText(query) {
  const [decisions, records] = await Promise.all([loadDecisions(), listRecords()]);
  if (!decisions.length) { await ensureIndexed(); return forAgent({ state: 'indexing' }); }
  const hits = buildEngine(decisions).searchDecisions(query, 3);
  const link = new Map(decisions.map((d) => [d.id, d.source?.url || null]));
  const open = await Promise.all(hits.map((h) => canOpen(h.id, records)));
  return { results: hits.filter((_, i) => open[i]).map((h) => ({ ...h, link: link.get(h.id) })), advisory: ADVISORY };
}
