// Forge glue for the check: supplies real dependencies (KVS, Jira, Confluence) to the shared
// flow in src/check/service.js. Decisions about caching, permissions and sample mode live there.
import api, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { issueText } from '../../../src/jira/adf-text.js';
import { panelView as panel, lozenge, agentCheck, agentSearch } from '../../../src/check/service.js';
import { listRecords, ensureIndexed } from './index-store.js';

const AUDIT_DAYS = 90;

// who is api.asUser() (panel) or api.asApp() (status lozenge, which has no user).
const fetchText = (who, issueKey) => async () => {
  const res = await who.requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading ${issueKey}`);
  return issueText((await res.json()).fields);
};

// One audit entry per computed check. No ticket text. driftNote() reads decisionId/classification/at.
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

// Audit entries (they expire after 90 days; driftNote keeps only the last 30).
async function recentAudit() {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('audit:')).limit(50);
    if (cursor) q = q.cursor(cursor);
    const res = await q.getMany();
    out.push(...res.results.map((r) => r.value));
    cursor = res.nextCursor;
  } while (cursor);
  return out;
}

// Can this user open the decision page? Fetched AS the user, so Confluence enforces its permissions.
// Fails closed: any error (no user context, no consent, network) means "cannot see".
async function canOpenPage(pageId) {
  try {
    return (await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}`)).ok;
  } catch (e) {
    console.error(`permission check failed for page ${pageId}: ${e.message}`);
    return false;
  }
}

const base = { kv: kvs, listRecords, canOpenPage, writeAudit, recentAudit, ensureIndexed, now: () => Date.now() };
const forUser = (who, issueKey) => ({ ...base, fetchText: fetchText(who, issueKey) });

export const panelView = (args) => panel(forUser(api.asUser(), args.issueKey), args);
export const lozengeStatus = (args) => lozenge(forUser(api.asApp(), args.issueKey), args);
export const checkChangeText = (text) => agentCheck(base, text);
export const searchDecisionText = (query) => agentSearch(base, query);
