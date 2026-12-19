// Numbers, sentences and rows for the index page: the insight headline, KPI tiles with their context lines,
// the "Decisions under pressure" table and the "All decisions" table. Pure.
// Everything per decision is limited to pages the viewer can open (DEC-103); the Decisions tile is a plain
// indexed count, as before. Words used everywhere: a "conflict" is a CONTRADICTS alert, a "reminder" is an
// ALREADY_DECIDED alert.
import { CHOICES } from './review.js';

const DAY = 86400000;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const STATUS = { ACTIVE: 'Active', SUPERSEDED: 'Superseded', UNDER_REVIEW: 'Under review', ARCHIVED: 'Archived' };
export const statusLabel = (r) => (r.status === 'malformed' ? 'Needs fixing' : r.status === 'failed' ? 'Failed' : STATUS[r.decisionStatus] || 'Unknown');

// Signal rules: Revisit = 2 or more reviewers say outdated; Watch = at least one conflict, not yet judged outdated.
export const signalOf = (conflicts, outdated) => (outdated >= 2 ? 'Revisit' : conflicts >= 1 ? 'Watch' : null);

// records: indexed page records. visibleIds: Set of page ids the viewer can open, or null (fails closed).
export function overview({ records, visibleIds, audit, reviews, now = Date.now(), days = 30 }) {
  const shown = visibleIds ? records.filter((r) => visibleIds.has(String(r.pageId))) : [];
  const idOf = new Map(shown.filter((r) => r.decision).map((r) => [r.decision.id, r]));
  const latest = new Map();
  for (const e of [...audit].sort((a, b) => a.at - b.at)) latest.set(e.issueKey, e);
  const slot = (id) => ({ conflicts: 0, reminders: 0, tickets: [], options: [], outdated: 0, exception: 0, followed: 0 });
  const by = new Map();
  const get = (id) => { if (!by.has(id)) by.set(id, slot(id)); return by.get(id); };
  const alertKeys = new Set();
  for (const e of latest.values()) {
    if (!idOf.has(e.decisionId) || e.at < now - days * DAY) continue;
    const s = get(e.decisionId);
    if (e.classification === 'CONTRADICTS') { s.conflicts++; s.tickets.push(e.issueKey); if (e.option) s.options.push(e.option); alertKeys.add(`${e.issueKey}:${e.decisionId}`); }
    else if (e.classification === 'ALREADY_DECIDED') { s.reminders++; alertKeys.add(`${e.issueKey}:${e.decisionId}`); }
  }
  let reviewedAlerts = 0;
  for (const r of reviews) {
    const [, issue, dec] = String(r.key || '').split(':');
    if (!CHOICES[r.choice] || !idOf.has(dec)) continue;
    get(dec)[r.choice]++;
    if (alertKeys.has(`${issue}:${dec}`)) reviewedAlerts++;
  }
  const conflicts = [...by.values()].reduce((a, s) => a + s.conflicts, 0);
  const reminders = [...by.values()].reduce((a, s) => a + s.reminders, 0);
  const totalAlerts = conflicts + reminders;

  const pressure = [...by].map(([id, s]) => {
    const record = idOf.get(id);
    const reviewers = s.outdated + s.exception + s.followed;
    return {
      id, title: record.decision.title || record.title, url: record.url || null, conflicts: s.conflicts, tickets: s.tickets, options: s.options,
      reviews: { outdated: s.outdated, exception: s.exception, followed: s.followed, notReviewed: Math.max(0, s.conflicts - reviewers) },
      outcomes: [s.outdated && `${s.outdated} outdated`, s.followed && `${s.followed} still valid`, s.exception && `${s.exception} exception`].filter(Boolean).join(' · ') || 'Not reviewed yet',
      signal: signalOf(s.conflicts, s.outdated),
      sentence: `${id} ${record.decision.title || record.title}: challenged ${plural(s.conflicts, 'time', 'times')} this month, ${reviewers ? `${s.outdated} of ${plural(reviewers, 'reviewer', 'reviewers')} say it's outdated.` : 'not reviewed yet.'}`,
    };
  }).filter((p) => p.signal)
    .sort((a, b) => (a.signal === 'Revisit' ? 0 : 1) - (b.signal === 'Revisit' ? 0 : 1) || b.conflicts - a.conflicts || a.id.localeCompare(b.id, undefined, { numeric: true }));
  const revisit = pressure.filter((p) => p.signal === 'Revisit');

  const rows = shown.map((r) => ({
    pageId: r.pageId, title: r.title, url: r.url || null, status: r.status, error: r.error || null,
    statusLabel: statusLabel({ status: r.status, decisionStatus: r.decision?.status }), owner: r.decision?.owner || null,
    conflicts: r.decision ? by.get(r.decision.id)?.conflicts || 0 : null,
    reminders: r.decision ? by.get(r.decision.id)?.reminders || 0 : null, indexedAt: r.indexedAt,
  })).sort((a, b) => (b.conflicts ?? -1) - (a.conflicts ?? -1) || a.title.localeCompare(b.title, undefined, { numeric: true }));

  const ok = records.filter((r) => r.status === 'ok');
  return {
    insight: revisit.length
      ? { tone: 'warning', title: `${plural(revisit.length, 'decision needs', 'decisions need')} attention`, lines: revisit.slice(0, 3).map((p) => ({ id: p.id, text: p.sentence })) }
      : { tone: 'success', title: 'No decisions are under pressure right now.', lines: [] },
    tiles: {
      decisions: { value: ok.length, context: `${ok.filter((r) => r.decision?.status === 'ACTIVE').length} active` },
      alerts: { value: totalAlerts, context: `${plural(conflicts, 'conflict', 'conflicts')} · ${plural(reminders, 'reminder', 'reminders')}` },
      reviewed: totalAlerts
        ? { value: `${Math.round((100 * reviewedAlerts) / totalAlerts)}%`, context: `${reviewedAlerts} of ${plural(totalAlerts, 'alert', 'alerts')}` }
        : { value: '0%', context: 'no alerts yet' },
      attention: { value: revisit.length, context: revisit.length ? 'to revisit' : 'nothing to do', warning: revisit.length > 0 },
    },
    pressure, rows,
  };
}
