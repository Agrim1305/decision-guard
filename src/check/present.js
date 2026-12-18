// Turns an engine receipt into what a Jira surface shows. Pure, so it is tested without Forge.
// Amber "Review suggested" only for alert classes (CONTRADICTS, ALREADY_DECIDED); everything else is quiet.

export const RESTRICTED_MESSAGE = 'A restricted decision may apply. Ask the decision owner.';

// The lozenge next to the panel label. 'moved' is Atlassian's amber.
export const statusFor = (receipt) => (receipt.alert
  ? { type: 'lozenge', value: { label: 'Review suggested', type: 'moved' } }
  : { type: 'lozenge', value: { label: 'No conflicts', type: 'default' } });

// Does showing this receipt reveal a decision page? Only then do we need a per-user permission check.
export const revealsDecision = (receipt) => !!receipt.decision && receipt.classification !== 'NO_MATCH';

// canSee: whether the viewing user can open the decision page (fetched asUser). Ignored when nothing is revealed.
// drift: optional note string from driftNote(); shown only on receipts that reveal the decision.
export function present(receipt, canSee = true, drift = null) {
  const status = statusFor(receipt);
  if (!revealsDecision(receipt)) return { state: 'quiet', status, classification: receipt.classification };
  if (!canSee) {
    // No titles, owners or evidence: only the fact that something restricted may apply.
    return receipt.alert
      ? { state: 'restricted', status, message: RESTRICTED_MESSAGE }
      : { state: 'quiet', status, classification: receipt.classification };
  }
  if (!receipt.alert) {
    const d = receipt.decision;
    return { state: 'quiet', status, classification: receipt.classification, related: { id: d.id, title: d.title, link: d.link }, ...(drift && { drift }) };
  }
  return {
    state: 'review', status, classification: receipt.classification, rule: receipt.rule,
    decision: receipt.decision, matched: receipt.matched, evidence: receipt.evidence,
    evidenceSuspicious: receipt.evidenceSuspicious, verify: receipt.verify,
    ...(drift && { drift }),
  };
}

// What a coding agent (MCP) or Rovo chat gets: the same view as the panel, minus the Jira lozenge,
// plus a plain sentence and the advisory note. The agent explains this; it never re-decides it.
export const ADVISORY = 'Advisory only: Decision Guard validates, it does not enforce. The decision owner or the team decides.';

// Sample decisions ship with the app; they are not the team's records, and the wording must not say so.
export const reviewHeadline = (classification, sample) => (classification === 'ALREADY_DECIDED'
  ? 'This work may re-open a decision your team already made.'
  : `This work may conflict with a${sample ? ' sample' : ' recorded team'} decision.`);
export const quietHeadline = (sample) => (sample ? 'No conflicts with sample decisions.' : 'No conflicts with recorded decisions.');

const MESSAGES = {
  review: 'This change may conflict with a recorded team decision. Review the receipt before proceeding.',
  reviewSample: 'This change may conflict with a sample decision. Review the receipt before proceeding.',
  restricted: RESTRICTED_MESSAGE,
  indexing: 'Decision Guard is still indexing the team decisions. Try again in a minute.',
};

export function forAgent(view) {
  const { status, ...rest } = view; // eslint-disable-line no-unused-vars
  const message = (view.sample && view.state === 'review' && MESSAGES.reviewSample) || MESSAGES[view.state]
    || (view.related ? `No conflict found. Related decision: ${view.related.id}.`
      : `No conflict with any ${view.sample ? 'sample' : 'recorded'} decision.`);
  return { ...rest, message, advisory: ADVISORY };
}
