// Issue panel resolver: receipt, Mark reviewed, Undo.
import Resolver from '@forge/resolver';
import { panelView } from '../lib/check.js';
import { MATCHER_VERSION } from '../../../src/matcher/index.js';
import { saveReview, undoReview } from '../../../src/check/review.js';
import { kv } from '../lib/review-store.js';

const resolver = new Resolver();

// The issue key and id come from the UI's product context. A user can only ever check issues
// they can read, because the issue is fetched asUser.
resolver.define('getReceipt', async ({ payload }) => {
  try {
    return { ...(await panelView({ issueId: payload.issueId, issueKey: payload.issueKey })), matcherVersion: MATCHER_VERSION };
  } catch (e) {
    console.error(`panel failed for ${payload.issueKey}: ${e.message}`);
    return { state: 'error', message: 'Decision Guard could not check this issue. Try again shortly.' };
  }
});

// Mark reviewed / undo. The reviewer is the signed-in user (Forge's context), never a value from the payload.
resolver.define('markReviewed', async ({ payload, context }) => saveReview(kv, {
  issueKey: payload.issueKey, decisionId: payload.decisionId, choice: payload.choice, accountId: context.accountId, now: Date.now(),
}));
resolver.define('undoReview', async ({ payload }) => undoReview(kv, { issueKey: payload.issueKey, decisionId: payload.decisionId }));

export const handler = resolver.getDefinitions();
