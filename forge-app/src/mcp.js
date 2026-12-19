// Rovo actions exposed as MCP tools (and to the Rovo agent). Thin wrappers: the engine, the
// permission check and the audit all live in lib/check.js, shared with the Jira panel.
import { checkChangeText, searchDecisionText } from './lib/check.js';
import { validateDecisionText } from '../../src/check/validate.js';
import { listRecords } from './lib/index-store.js';
import { kvs } from '@forge/kvs';

const MAX_CHARS = 4000;
const asText = (v) => String(v ?? '').trim().slice(0, MAX_CHARS);

// Tools return JSON text: easy for an agent to read, and exactly what Forge returns for strings.
// Remember that an agent tool was called at least once (a timestamp, nothing else), for the Getting started checklist.
const markUsed = async () => {
  try { if (!(await kvs.get('meta:used'))) await kvs.set('meta:used', { at: Date.now() }); } catch (e) { console.error(`meta:used failed: ${e.message}`); }
};

const run = (name, input, fn) => async (payload) => {
  await markUsed();
  const text = asText(payload?.[input]);
  if (!text) return JSON.stringify({ error: `Provide ${input}.` });
  try {
    return JSON.stringify(await fn(text), null, 2);
  } catch (e) {
    console.error(`${name} failed: ${e.message}`);
    return JSON.stringify({ error: 'Decision Guard could not complete the check. Try again shortly.' });
  }
};

export const checkChange = run('check_change', 'text', checkChangeText);
export const searchDecisions = run('search_decisions', 'query', searchDecisionText);

// Read-only: runs the existing parser on a drafted decision. Writes nothing, publishes nothing.
export const validateDecision = run('validate_decision', 'text', async (text) => validateDecisionText(text, (await listRecords()).map((r) => r.decision?.id).filter(Boolean)));
