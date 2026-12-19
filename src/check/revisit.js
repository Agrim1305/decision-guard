// "Decisions to revisit": which decisions are under pressure, in one plain sentence each, and a copyable
// draft of a replacement. Pure. Nothing here writes anywhere.
import { CHOICES } from './review.js';

const DAY = 86400000;

// audit: entries { issueKey, decisionId, classification, at, option? }; the latest entry per issue counts once,
// as in driftNote. reviews: [{ key: 'review:VOX-1:DEC-1', choice, ... }].
export function revisitList({ audit, reviews, now = Date.now(), days = 30 }) {
  const latest = new Map();
  for (const e of [...audit].sort((a, b) => a.at - b.at)) latest.set(e.issueKey, e);
  const by = new Map();
  const slot = (id) => { if (!by.has(id)) by.set(id, { id, challenges: 0, tickets: [], options: [], reviews: { followed: 0, exception: 0, outdated: 0 } }); return by.get(id); };
  for (const e of latest.values()) {
    if (e.classification === 'CONTRADICTS' && e.decisionId && e.at >= now - days * DAY) {
      const s = slot(e.decisionId);
      s.challenges++; s.tickets.push(e.issueKey); if (e.option) s.options.push(e.option);
    }
  }
  for (const r of reviews) {
    const id = String(r.key || '').split(':')[2];
    if (id && CHOICES[r.choice]) slot(id).reviews[r.choice]++;
  }
  return [...by.values()]
    .filter((s) => s.challenges > 0 || s.reviews.outdated > 0)
    .map((s) => ({ ...s, highlight: s.reviews.outdated >= 2, sentence: sentenceFor(s) }))
    .sort((a, b) => b.challenges - a.challenges || b.reviews.outdated - a.reviews.outdated || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

function sentenceFor(s) {
  const parts = [`${s.id} was challenged ${s.challenges} time${s.challenges === 1 ? '' : 's'} this month`];
  const o = s.reviews.outdated;
  if (o) parts.push(`${o} reviewer${o === 1 ? '' : 's'} said it looks outdated`);
  return `${parts.join('; ')}.${o >= 2 ? ' Worth revisiting.' : ''}`;
}

// Keep only decisions this viewer can open (DEC-103). visibleIds: Set of page ids, or null if the viewer's
// search failed, which shows nothing. pageIdOf: decision id -> page id.
export function onlyVisible(items, pageIdOf, visibleIds) {
  if (!visibleIds) return [];
  return items.filter((i) => pageIdOf.has(i.id) && visibleIds.has(String(pageIdOf.get(i.id))));
}

export const nextDecisionNumber = (ids) => 1 + Math.max(0, ...ids.map((id) => Number(String(id).match(/^DEC-(\d+)$/)?.[1] || 0)));

// Text to copy into a new Confluence page. No invented facts: anything the data cannot say is a <placeholder>.
export function draftReplacement({ decision, item, nextNumber, today }) {
  const shared = item.options.length && item.options.length === item.challenges && new Set(item.options).size === 1 ? item.options[0] : null;
  const r = item.reviews;
  const lines = [
    `Title: DEC-${nextNumber}: <short title for the replacement of ${decision.id}>`,
    'Status: ACTIVE',
    `Supersedes: ${decision.id}`,
    '',
    'Owner: <name>',
    `Date: ${today}`,
    `Component: ${decision.component}`,
    `Scope: ${decision.scope || '<where it applies>'}`,
    ...(decision.aliases?.length ? [`Aliases: ${decision.aliases.join(', ')}`] : []),
    `Chosen: ${shared || '<the option the team now chooses>'}`,
    'Rejected options:',
    `- ${decision.chosen} (<why it no longer fits>)`,
    '',
    `Context: ${decision.id} was challenged ${item.challenges} time${item.challenges === 1 ? '' : 's'} in 30 days by ${who(item)}. `
      + `Reviews: ${r.outdated} said it looks outdated, ${r.exception} approved an exception, ${r.followed} said it is still valid. <what changed, in 2-3 sentences>`,
  ];
  return lines.filter((l, i) => !(l === '' && i === 3)).join('\n');
}

// Who challenged it: ticket keys, and agent checks as a count (their ids are internal hashes, never shown).
function who(item) {
  const tickets = item.tickets.filter((k) => !String(k).startsWith('mcp:'));
  const agents = (item.agentChecks || 0) + (item.tickets.length - tickets.length);
  const parts = [];
  if (tickets.length) parts.push(tickets.join(', '));
  if (agents) parts.push(agents === 1 ? 'a Rovo or coding-agent check' : `${agents} Rovo or coding-agent checks`);
  return parts.join(' and ') || 'no recorded tickets';
}
