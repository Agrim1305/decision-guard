// Jira descriptions are Atlassian Document Format (JSON). The matcher wants plain text.
// Collect every text node; block nodes end with a newline so sentences don't run together.
const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'tableRow', 'rule', 'panel']);

export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  let out = node.type === 'text' ? node.text || '' : node.type === 'hardBreak' ? '\n' : '';
  if (node.type === 'mention') out = node.attrs?.text || '';
  for (const child of node.content || []) out += adfToText(child);
  return BLOCKS.has(node.type) ? out + '\n' : out;
}

// What we check for an issue: summary plus description, trimmed.
export const issueText = (fields) => `${fields?.summary || ''}\n${adfToText(fields?.description)}`.trim();
