// Numbers, sentences and rows for the index page: the insight headline, KPI tiles with their context lines,
// the "Decisions under pressure" table and the "All decisions" table. Pure.
// Everything per decision is limited to pages the viewer can open (DEC-103); the Decisions tile is a plain
// indexed count, as before. Words used everywhere: a "conflict" is a CONTRADICTS alert, a "reminder" is an
// ALREADY_DECIDED alert.
import { CHOICES } from './review.js';

const DAY = 86400000;
export const isAgentCheck = (issueKey) => String(issueKey).startsWith('mcp:');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const STATUS = { ACTIVE: 'Active', SUPERSEDED: 'Superseded', UNDER_REVIEW: 'Under review', ARCHIVED: 'Archived' };
export const statusLabel = (r) => (r.status === 'malformed' ? 'Needs fixing' : r.status === 'failed' ? 'Failed' : STATUS[r.decisionStatus] || 'Unknown');

// Signal rules: Revisit = 2 or more reviewers say outdated; Watch = at least one conflict, not yet judged outdated.
export const signalOf = (conflicts, outdated) => (outdated >= 2 ? 'Revisit' : conflicts >= 1 ? 'Watch' : null);

// records: indexed page records. visibleIds: Set of page ids the viewer can open, or null (fails closed).
export function overview({ records, visibleIds, audit, reviews, now = Date.now(), days = 30, agentUsed = false }) {
  const shown = visibleIds ? records.filter((r) => visibleIds.has(String(r.pageId))) : [];
  const idOf = new Map(shown.filter((r) => r.decision).map((r) => [r.decision.id, r]));
  const latest = new Map();
  for (const e of [...audit].sort((a, b) => a.at - b.at)) latest.set(e.issueKey, e);
  const slot = (id) => ({ conflicts: 0, reminders: 0, tickets: [], marks: [], realConflicts: 0, agentChecks: 0, options: [], outdated: 0, exception: 0, followed: 0 });
  const by = new Map();
  const get = (id) => { if (!by.has(id)) by.set(id, slot(id)); return by.get(id); };
  const alertKeys = new Set();
  let reviewable = 0; // alerts that came from a ticket, so a person can review them
  for (const e of latest.values()) {
    if (!idOf.has(e.decisionId) || e.at < now - days * DAY) continue;
    const s = get(e.decisionId);
    // Agent checks (Rovo and MCP, ids "mcp:<hash>") have no ticket, so they cannot be reviewed: they count as
    // challenges and alerts, but not toward review coverage or the Not reviewed count.
    const agent = isAgentCheck(e.issueKey);
    if (e.classification === 'CONTRADICTS') {
      s.conflicts++;
      if (e.option) s.options.push(e.option);
      if (agent) s.agentChecks++;
      else { s.realConflicts++; reviewable++; s.tickets.push(e.issueKey); s.marks.push({ key: e.issueKey, at: e.at }); alertKeys.add(`${e.issueKey}:${e.decisionId}`); }
    } else if (e.classification === 'ALREADY_DECIDED') {
      s.reminders++;
      if (!agent) { reviewable++; alertKeys.add(`${e.issueKey}:${e.decisionId}`); }
    }
  }
  // Reviews use the same 30-day window as conflicts. reviewedAlerts: reviews that belong to an alert in the window.
  let reviewedAlerts = 0;
  const verdictOf = new Map(); // `${issue}:${decision}` -> choice, same 30-day window
  const said = { outdated: 0, followed: 0, exception: 0 };
  for (const r of reviews) {
    const [, issue, dec] = String(r.key || '').split(':');
    if (!CHOICES[r.choice] || !idOf.has(dec) || !(r.at >= now - days * DAY)) continue;
    get(dec)[r.choice]++;
    verdictOf.set(`${issue}:${dec}`, { choice: r.choice, at: r.at });
    if (alertKeys.has(`${issue}:${dec}`)) { reviewedAlerts++; said[r.choice]++; }
  }
  const conflicts = [...by.values()].reduce((a, s) => a + s.conflicts, 0);
  const reminders = [...by.values()].reduce((a, s) => a + s.reminders, 0);
  const totalAlerts = conflicts + reminders;

  const pressure = [...by].map(([id, s]) => {
    const record = idOf.get(id);
    const reviewers = s.outdated + s.exception + s.followed;
    return {
      id, title: record.decision.title || record.title, url: record.url || null, conflicts: s.conflicts, tickets: s.tickets, options: s.options,
      marks: marksFor(id, s.marks, verdictOf, now),
      reviews: { outdated: s.outdated, exception: s.exception, followed: s.followed, notReviewed: Math.max(0, s.realConflicts - reviewers) },
      agentChecks: s.agentChecks,
      outcomes: [s.outdated && `${s.outdated} outdated`, s.followed && `${s.followed} still valid`, s.exception && `${s.exception} exception`].filter(Boolean).join(' · ') || 'Not reviewed yet',
      signal: signalOf(s.conflicts, s.outdated),
      sentence: s.conflicts === 0
        ? `${id} ${record.decision.title || record.title}: ${plural(s.outdated, 'reviewer says', 'reviewers say')} it's outdated (no new conflicts this month).`
        : `${id} ${record.decision.title || record.title}: challenged ${plural(s.conflicts, 'time', 'times')} this month, ${reviewers ? `${s.outdated} of ${plural(reviewers, 'reviewer', 'reviewers')} say it's outdated.` : 'not reviewed yet.'}`,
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
  const active = ok.filter((r) => r.decision?.status === 'ACTIVE').length;
  const pct = reviewable ? Math.round((100 * reviewedAlerts) / reviewable) : 0;
  return {
    insight: revisit.length
      ? { tone: 'warning', title: `${plural(revisit.length, 'decision needs', 'decisions need')} attention`, lines: revisit.slice(0, 3).map((p) => ({ id: p.id, text: p.sentence })) }
      : { tone: 'success', title: 'No decisions are under pressure right now.', lines: [] },
    health: {
      // What reviewers said about this month's alerts. The four parts always add up to the alerts.
      donut: [
        { label: 'Outdated', value: said.outdated }, { label: 'Still valid', value: said.followed },
        { label: 'Approved exception', value: said.exception }, { label: 'Not reviewed', value: Math.max(0, reviewable - reviewedAlerts) },
      ],
      alerts: totalAlerts,
      reviewable,
      coverage: { label: 'Review coverage', value: `${pct}%`, context: reviewable ? `${reviewedAlerts} of ${plural(reviewable, 'alert', 'alerts')}` : 'no alerts yet', ratio: reviewable ? reviewedAlerts / reviewable : 0 },
      decisions: { label: 'Decisions tracked', value: String(ok.length), context: `${active} active`, ratio: ok.length ? active / ok.length : 0 },
      conflicts: { label: 'Conflicts this month', value: String(conflicts), context: plural(reminders, 'reminder', 'reminders') },
    },
    trend: weeklyConflicts(latest, idOf, now),
    activity: recentActivity({ latest, reviews, idOf, now }),
    checklist: checklist({ decisions: ok.length, alertSeen: audit.some((e) => e.classification === 'CONTRADICTS' || e.classification === 'ALREADY_DECIDED'), reviewed: reviews.some((r) => CHOICES[r.choice]), agentUsed }),
    pressure, rows,
  };
}

// Getting started: each step is detected from real data. The agent step is optional but counts when done.
export function checklist({ decisions, alertSeen, reviewed, agentUsed }) {
  const steps = [
    { id: 'installed', title: 'Installed', done: true, detail: 'Decision Guard is running on this site.' },
    { id: 'decisions', title: decisions ? `Decisions found (${decisions})` : 'Add your first decision', done: decisions > 0, detail: decisions ? 'Real decisions replace the sample ones.' : 'Create a Confluence page with the label "decision".', howTemplate: !decisions },
    { id: 'alert', title: 'First alert seen', done: alertSeen, detail: 'Create a Jira ticket that goes against a decision.' },
    { id: 'review', title: 'Review an alert', done: reviewed, detail: 'Open a flagged ticket and click Mark reviewed.' },
    { id: 'agent', title: 'Try the Rovo agent or a coding agent', done: agentUsed, optional: true, detail: "Ask Rovo: 'Is it OK if we…'" },
  ];
  const done = steps.filter((x) => x.done).length;
  return { steps, done, total: steps.length, progress: `${done} of ${steps.length} done`, showAtTop: done < 3 };
}

// Conflicts per week for the last 8 weeks, oldest first, only for decisions the viewer can open.
export function weeklyConflicts(latest, idOf, now, weeks = 8) {
  const out = Array(weeks).fill(0);
  for (const e of latest.values()) {
    if (e.classification !== 'CONTRADICTS' || !idOf.has(e.decisionId)) continue;
    const w = Math.floor((now - e.at) / (7 * DAY));
    if (w >= 0 && w < weeks) out[weeks - 1 - w]++;
  }
  return out;
}

// Newest alerts and reviews first, at most 6, only for decisions the viewer can open. Plain sentences, no codes.
export function recentActivity({ latest, reviews, idOf, now, max = 6 }) {
  const items = [];
  for (const e of latest.values()) {
    if (!idOf.has(e.decisionId)) continue;
    if (e.classification === 'CONTRADICTS') items.push({ kind: 'conflict', at: e.at, text: `${e.issueKey} conflicts with ${e.decisionId}` });
    else if (e.classification === 'ALREADY_DECIDED') items.push({ kind: 'reminder', at: e.at, text: `${e.issueKey} reopens ${e.decisionId}, which was already decided` });
  }
  for (const r of reviews) {
    const [, issue, dec] = String(r.key || '').split(':');
    if (CHOICES[r.choice] && idOf.has(dec) && r.at <= now) items.push({ kind: 'review', at: r.at, text: `${issue} reviewed against ${dec}: ${CHOICES[r.choice]}` });
  }
  return items.sort((a, b) => b.at - a.at).slice(0, max);
}

// One mark per ticket that challenged the decision (or was reviewed against it) in the window: key, how long ago, and the
// reviewer's verdict (outdated, followed, exception) or null. No ticket text is stored, so none is shown.
function marksFor(id, challenged, verdictOf, now) {
  const seen = new Set();
  const marks = challenged.map((m) => { seen.add(m.key); return { key: m.key, daysAgo: Math.floor((now - m.at) / DAY), verdict: verdictOf.get(`${m.key}:${id}`)?.choice || null }; });
  for (const [k, v] of verdictOf) {
    const [key, dec] = k.split(':');
    if (dec === id && !seen.has(key)) marks.push({ key, daysAgo: Math.floor((now - v.at) / DAY), verdict: v.choice });
  }
  return marks.sort((a, b) => a.daysAgo - b.daysAgo || a.key.localeCompare(b.key, undefined, { numeric: true }));
}

// Chips only for tickets the viewer can open: visibleKeys is what one batched Jira search, run as the viewer, returned.
// Fails closed: no search result means no chips.
export const visibleMarks = (marks, visibleKeys) => (visibleKeys ? marks.filter((m) => visibleKeys.has(m.key)) : []);
