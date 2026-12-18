// Drift signal on top of the matcher's driftFor(): count each issue/check once (latest audit entry
// wins), so re-computing the same ticket after a re-index doesn't inflate the number.
import { driftFor } from '../matcher/index.js';

export function driftNote(decisionId, auditEntries, now = Date.now()) {
  const latest = new Map();
  for (const e of [...auditEntries].sort((a, b) => a.at - b.at)) latest.set(e.issueKey, e);
  const { count, reviewSuggested } = driftFor(decisionId, [...latest.values()], now);
  return reviewSuggested
    ? `This decision has been contradicted ${count} times in 30 days. Owner review suggested.`
    : null;
}
