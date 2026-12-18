// Sample mode: when a site has no real decisions indexed, the engine runs on the bundled seed
// decisions so the product can be tried with Jira alone. Pure, no Forge imports.
import { parseDecision } from '../matcher/index.js';
import { SAMPLE_FILES } from './texts.js';

// Each sample decision links to its own file in the repo, so the full decision can be read.
export const REPO_BLOB = 'https://github.com/Agrim1305/decision-guard/blob/main/';
export const sampleLink = (file) => `${REPO_BLOB}seed/decisions/${file}`;
export const SAMPLE_BANNER = "Sample decisions: add Confluence pages labelled 'decision' to use your own";

export const sampleDecisions = () => SAMPLE_FILES
  .map(({ file, text }) => parseDecision(text, { url: sampleLink(file) }))
  .filter((p) => p.ok)
  .map((p) => p.decision);
