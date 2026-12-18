import Resolver from '@forge/resolver';
import { panelView } from '../lib/check.js';
import { MATCHER_VERSION } from '../../../src/matcher/index.js';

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

export const handler = resolver.getDefinitions();
