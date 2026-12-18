// Sample mode: when a site has no real decisions indexed, the engine runs on the bundled seed
// decisions so the product can be tried with Jira alone. Pure, no Forge imports.
import { parseDecision } from '../matcher/index.js';
import { SAMPLE_TEXTS } from './texts.js';

// Sample decisions have no Confluence page; their link is the template they were written in.
export const TEMPLATE_URL = 'https://github.com/Agrim1305/decision-guard#decision-template';
export const SAMPLE_BANNER = "Sample decisions: add Confluence pages labelled 'decision' to use your own";

export const sampleDecisions = () => SAMPLE_TEXTS
  .map((t) => parseDecision(t, { url: TEMPLATE_URL }))
  .filter((p) => p.ok)
  .map((p) => p.decision);
