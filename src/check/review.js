// "Mark reviewed": one stored choice per issue and decision, with who and when. The reviewer is stored as
// an account id only and shown with the UI Kit User component, so the app needs no extra scope.
// kv: { get, set, del }. Pure: the Forge storage is injected.

export const CHOICES = {
  followed: "Still valid, we'll follow it",
  exception: 'Approved exception',
  outdated: 'Decision looks outdated',
};
export const reviewKey = (issueKey, decisionId) => `review:${issueKey}:${decisionId}`;
const KEY_OK = /^[A-Z][A-Z0-9_]*-\d+$/;
const DEC_OK = /^DEC-\d+$/;

export async function saveReview(kv, { issueKey, decisionId, accountId, choice, now }) {
  if (!CHOICES[choice]) return { ok: false, error: 'Unknown choice.' };
  if (!KEY_OK.test(String(issueKey)) || !DEC_OK.test(String(decisionId))) return { ok: false, error: 'Unknown issue or decision.' };
  if (!accountId) return { ok: false, error: 'No signed-in user.' };
  const review = { accountId, choice, at: now };
  await kv.set(reviewKey(issueKey, decisionId), review);
  return { ok: true, review };
}

export async function undoReview(kv, { issueKey, decisionId }) {
  if (!KEY_OK.test(String(issueKey)) || !DEC_OK.test(String(decisionId))) return { ok: false, error: 'Unknown issue or decision.' };
  await kv.del(reviewKey(issueKey, decisionId));
  return { ok: true };
}

// What the panel shows next to an alert, or null.
export async function reviewFor(kv, issueKey, decisionId) {
  const r = await kv.get(reviewKey(issueKey, decisionId));
  return r ? { ...r, label: CHOICES[r.choice] || r.choice } : null;
}
