// Parses a decision page written in the Decision Guard template.
// Never throws: a page that doesn't fit the template comes back as
// { ok: false, reason } so the indexer can flag it instead of crashing.

const STATUSES = new Set(['ACTIVE', 'SUPERSEDED', 'UNDER_REVIEW', 'ARCHIVED']);
const LIST_FIELDS = { 'rejected options': 'rejected', constraints: 'constraints' };
const SCALAR_FIELDS = {
  title: 'title', status: 'status', supersedes: 'supersedes', owner: 'owner', date: 'date',
  component: 'component', scope: 'scope', excludes: 'excludes', aliases: 'aliases',
  chosen: 'chosen', context: 'context',
};

function splitOption(line) {
  // "MongoDB (weak consistency)" -> { name: 'MongoDB', reason: 'weak consistency' }
  const m = line.match(/^([^(]+?)\s*(?:\((.*)\))?\s*$/);
  return { name: (m ? m[1] : line).trim(), reason: m && m[2] ? m[2].trim() : '' };
}

const csv = (s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []);

export function parseDecision(text, source = {}) {
  const raw = { rejected: [], constraints: [] };
  let list = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet && list) { raw[list].push(bullet[1].trim()); continue; }
    const kv = line.match(/^\s*([A-Za-z ]+?)\s*:\s*(.*)$/);
    if (!kv) { if (line.trim()) list = null; continue; }
    const key = kv[1].toLowerCase();
    if (LIST_FIELDS[key]) { list = LIST_FIELDS[key]; continue; }
    list = null;
    if (SCALAR_FIELDS[key]) raw[SCALAR_FIELDS[key]] = kv[2].trim();
  }

  const idMatch = (raw.title || '').match(/^(DEC-\d+)\s*:\s*(.+)$/);
  const status = (raw.status || '').toUpperCase().replace(/\s+/g, '_');
  const problems = [];
  if (!idMatch) problems.push('Title must look like "DEC-<n>: <title>"');
  if (!STATUSES.has(status)) problems.push(`Status must be one of ${[...STATUSES].join(', ')}`);
  if (!raw.component) problems.push('Component is missing');
  if (!raw.chosen) problems.push('Chosen is missing');
  if (problems.length) return { ok: false, reason: problems.join('; '), source };

  return {
    ok: true,
    decision: {
      id: idMatch[1],
      title: idMatch[2].trim(),
      status,
      supersedes: raw.supersedes ? raw.supersedes.match(/DEC-\d+/)?.[0] || null : null,
      owner: raw.owner || 'Unknown',
      date: raw.date || null,
      component: raw.component,
      scope: raw.scope || '',
      excludes: csv(raw.excludes),
      aliases: csv(raw.aliases),
      chosen: raw.chosen,
      rejected: raw.rejected.map(splitOption),
      constraints: raw.constraints.map((c) => c.trim()),
      context: raw.context || '',
      source,
    },
  };
}
