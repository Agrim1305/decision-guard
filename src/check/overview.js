// Numbers and rows for the index page: stat tiles, per-decision alert counts, the "All decisions" table.
// Pure. Everything per decision is limited to pages the viewer can open (DEC-103); only the indexed
// count in the first tile is a plain number, as before.
import { revisitList } from './revisit.js';
import { CHOICES } from './review.js';

const DAY = 86400000;
const ALERTS = new Set(['CONTRADICTS', 'ALREADY_DECIDED']);

// records: indexed page records. visibleIds: Set of page ids the viewer can open, or null (fails closed).
export function overview({ records, visibleIds, audit, reviews, now = Date.now(), days = 30 }) {
  const shown = visibleIds ? records.filter((r) => visibleIds.has(String(r.pageId))) : [];
  const idOf = new Map(shown.filter((r) => r.decision).map((r) => [r.decision.id, r]));
  const latest = new Map();
  for (const e of [...audit].sort((a, b) => a.at - b.at)) latest.set(e.issueKey, e);
  const perDecision = new Map();
  for (const e of latest.values()) {
    if (ALERTS.has(e.classification) && idOf.has(e.decisionId) && e.at >= now - days * DAY) {
      perDecision.set(e.decisionId, (perDecision.get(e.decisionId) || 0) + 1);
    }
  }
  const reviewed = reviews.filter((r) => CHOICES[r.choice] && r.at >= now - days * DAY && idOf.has(String(r.key || '').split(':')[2])).length;
  const revisit = revisitList({ audit, reviews, now }).filter((i) => idOf.has(i.id));
  const rows = shown.map((r) => ({
    pageId: r.pageId, title: r.title, url: r.url || null, status: r.status, error: r.error || null,
    decisionStatus: r.decision?.status || null, owner: r.decision?.owner || null,
    alerts: r.decision ? perDecision.get(r.decision.id) || 0 : null, indexedAt: r.indexedAt,
  }));
  return {
    tiles: {
      decisions: records.filter((r) => r.status === 'ok').length,
      alerts: [...perDecision.values()].reduce((a, b) => a + b, 0),
      reviewed,
      needRevisiting: revisit.filter((i) => i.highlight).length,
    },
    chart: [...perDecision].map(([decision, alerts]) => ({ decision, alerts })).sort((a, b) => b.alerts - a.alerts || a.decision.localeCompare(b.decision, undefined, { numeric: true })).slice(0, 8),
    revisit, rows,
  };
}
