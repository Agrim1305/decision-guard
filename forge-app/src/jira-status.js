// dynamicProperties handler for the jira:issueContext lozenge. Jira passes the issue in the payload.
import { lozengeStatus } from './lib/check.js';

export async function dynamicStatus(payload) {
  const { id, key } = payload.extension.issue;
  try {
    return { status: await lozengeStatus({ issueId: id, issueKey: key }) };
  } catch (e) {
    console.error(`status failed for ${key}: ${e.message}`);
    return { status: { type: 'lozenge', value: { label: 'Check unavailable', type: 'default' } } };
  }
}
