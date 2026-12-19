// validate_decision: run the existing parser on a drafted decision and say, in plain English, what is
// missing or invalid. Read-only: it never writes, and never invents a value. The parser is the matcher's own.
import { parseDecision } from '../matcher/index.js';
import { nextDecisionNumber } from './revisit.js';

const PLAIN = [
  [/^Title must look like.*$/, 'The title is missing or wrong. Add a line "Title: DEC-<number>: <short title>".'],
  [/^Status must be one of (.+)$/, 'The status is missing or wrong. Add "Status:" with one of $1.'],
  [/^Component is missing$/, 'The component is missing. Add "Component: <the area this applies to>".'],
  [/^Chosen is missing$/, 'The chosen option is missing. Add "Chosen: <the option the team picked>".'],
];

// existingIds: decision ids already indexed (read-only). The next free number is the highest + 1.
export function validateDecisionText(text, existingIds = []) {
  const nextNumber = nextDecisionNumber(existingIds);
  const parsed = parseDecision(text);
  const problems = [];
  if (!parsed.ok) {
    for (const part of parsed.reason.split('; ')) {
      const hit = PLAIN.find(([re]) => re.test(part));
      problems.push(hit ? part.replace(hit[0], hit[1]) : part);
    }
  }
  const d = parsed.ok ? parsed.decision : null;
  if (d && existingIds.includes(d.id)) problems.push(`${d.id} is already in use. Use DEC-${nextNumber} instead.`);
  if (d && !d.rejected.length && !d.constraints.length) {
    problems.push('No rejected options are listed. Add "Rejected options:" with one "- <option> (<reason>)" line per option the team ruled out; without them a conflicting choice cannot be flagged.');
  }
  if (d && (!d.owner || d.owner === 'Unknown')) problems.push('The owner is missing. Add "Owner: <name>" (ask the author; do not guess).');
  if (d && !d.date) problems.push('The date is missing. Add "Date: YYYY-MM-DD".');
  return problems.length
    ? { ok: false, nextNumber: `DEC-${nextNumber}`, problems, nextStep: 'Fix these in the draft, then check it again. Publish it as a Confluence page with the label "decision" only when it passes.' }
    : { ok: true, nextNumber: `DEC-${nextNumber}`, fields: { id: d.id, title: d.title, status: d.status, owner: d.owner, date: d.date, component: d.component, scope: d.scope, chosen: d.chosen, rejected: d.rejected, constraints: d.constraints }, nextStep: 'Publish it as a Confluence page and add the label "decision". Nothing has been published.' };
}
