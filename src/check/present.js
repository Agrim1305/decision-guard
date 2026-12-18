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
export function present(receipt, canSee = true) {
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
    return { state: 'quiet', status, classification: receipt.classification, related: { id: d.id, title: d.title, link: d.link } };
  }
  return {
    state: 'review', status, classification: receipt.classification, rule: receipt.rule,
    decision: receipt.decision, matched: receipt.matched, evidence: receipt.evidence,
    evidenceSuspicious: receipt.evidenceSuspicious, verify: receipt.verify,
  };
}
