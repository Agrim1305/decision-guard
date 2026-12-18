// The check itself: issue text -> engine receipt, cached and audited. Shared by the issue
// context status (dynamicProperties) and the panel resolver, so both show the same answer.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { createHash } from 'node:crypto';
import { buildEngine, MATCHER_VERSION } from '../../../src/matcher/index.js';
import { issueText } from '../../../src/jira/adf-text.js';
import { present, statusFor } from '../../../src/check/present.js';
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

// Can this user open the decision page? Fetched AS the user, so Confluence enforces its permissions.
async function userCanSee(receipt) {
  const rec = (await listRecords()).find((r) => r.decision?.id === receipt.decision.id);
  if (!rec) return false;
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${rec.pageId}`);
  return res.ok;
}

// What the panel shows for the current user.
export async function panelView(args) {
  const r = await getReceipt(api.asUser(), args);
  if (r.indexing) return { state: 'indexing' };
  const needsCheck = r.receipt.decision && r.receipt.classification !== 'NO_MATCH';
  return present(r.receipt, needsCheck ? await userCanSee(r.receipt) : true);
}

// What the lozenge shows. Runs with no user, so it only ever exposes the class, never decision details.
export async function lozengeStatus(args) {
  const r = await getReceipt(api.asApp(), args);
  return r.indexing
    ? { type: 'lozenge', value: { label: 'Indexing', type: 'default' } }
    : statusFor(r.receipt);
}
