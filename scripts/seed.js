// Seeds the demo site: Confluence space + labelled decision pages, Jira project + sample issues.
// Idempotent: re-running only creates what is missing. Existing pages are never rewritten
// (delete a page in Confluence to re-seed it).
//
//   node scripts/seed.js            # create what's missing
//   node scripts/seed.js --dry-run  # same reads, no writes
//
// Reads .env (ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN, CONFLUENCE_SPACE_KEY,
// JIRA_PROJECT_KEY). The token is only ever placed in the Authorization header; it is never logged.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.loadEnvFile(path.join(root, '.env'));

const DRY = process.argv.includes('--dry-run');
const { ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN, CONFLUENCE_SPACE_KEY, JIRA_PROJECT_KEY } = process.env;
for (const [k, v] of Object.entries({ ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN, CONFLUENCE_SPACE_KEY, JIRA_PROJECT_KEY })) {
  if (!v) { console.error(`Missing ${k} in .env`); process.exit(1); }
}
const SITE = ATLASSIAN_SITE.replace(/\/+$/, '');
const AUTH = 'Basic ' + Buffer.from(`${ATLASSIAN_EMAIL}:${ATLASSIAN_API_TOKEN}`).toString('base64');

// Which dev.json tickets become Jira issues: 4 conflicts, 1 already-decided, 5 clean (incl. adversarial twins).
const SAMPLE_TICKETS = ['D01', 'D07', 'D12', 'D17', 'D06', 'D04', 'D05', 'D15', 'D20', 'D40'];

// Extra realistic tickets that contradict DEC-1, so the drift signal (3+ in 30 days) can be shown.
// Not from eval/dev.json: they are demo data only and must never feed tuning.
const EXTRA_TICKETS = [
  { id: 'X01', summary: 'Move transcription to on-prem Whisper for privacy' },
  { id: 'X02', summary: 'Run Whisper locally for offline meetings' },
];

// ---- tiny HTTP helper: JSON in/out, retries 429/5xx, error text never includes headers ----
async function api(method, url, body, { allow404 = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(SITE + url, {
      method,
      headers: { Authorization: AUTH, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 1000 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (allow404 && res.status === 404) return null;
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}
const log = (m) => console.log(m);
const write = (what) => (DRY ? (log(`  [dry-run] would ${what}`), false) : true);

// ---- decision pages ----
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Markdown-ish template -> Confluence storage format: one <p> per field, <ul> for list fields.
// The indexer reverses this (block -> line, <li> -> "- item"), so the parser sees the original lines.
function toStorage(md) {
  const out = [];
  let inList = false;
  for (const line of md.split(/\r?\n/)) {
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${esc(bullet[1])}</li>`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }
    if (line.trim()) out.push(`<p>${esc(line.trim())}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

function loadPages() {
  return ['seed/decisions', 'docs/decisions'].flatMap((dir) =>
    readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.md')).sort().map((f) => {
      const md = readFileSync(path.join(root, dir, f), 'utf8');
      const title = md.match(/^Title:\s*(.+)$/m)?.[1].trim();
      if (!title) throw new Error(`${dir}/${f} has no Title: line`);
      return { file: `${dir}/${f}`, title, body: toStorage(md) };
    }));
}

async function seedConfluence() {
  log(`\nConfluence space ${CONFLUENCE_SPACE_KEY}`);
  const found = await api('GET', `/wiki/api/v2/spaces?keys=${encodeURIComponent(CONFLUENCE_SPACE_KEY)}`);
  let spaceId = found.results[0]?.id;
  if (spaceId) log('  space exists');
  else if (write(`create space ${CONFLUENCE_SPACE_KEY}`)) {
    // v1 endpoint: documented "Create space" (POST /wiki/rest/api/space).
    const sp = await api('POST', '/wiki/rest/api/space', { key: CONFLUENCE_SPACE_KEY, name: 'Voxa Decisions' });
    spaceId = String(sp.id);
    log(`  created space (id ${spaceId})`);
  }

  for (const p of loadPages()) {
    let page = spaceId
      ? (await api('GET', `/wiki/api/v2/spaces/${spaceId}/pages?title=${encodeURIComponent(p.title)}&limit=1`)).results[0]
      : null;
    if (!page) {
      if (!write(`create page "${p.title}"`)) continue;
      page = await api('POST', '/wiki/api/v2/pages', {
        spaceId, status: 'current', title: p.title, body: { representation: 'storage', value: p.body },
      });
      log(`  created  ${p.title}`);
    } else log(`  exists   ${p.title}`);

    const labels = (await api('GET', `/wiki/api/v2/pages/${page.id}/labels?limit=50`)).results.map((l) => l.name);
    if (!labels.includes('decision') && write(`label "${p.title}" decision`)) {
      await api('POST', `/wiki/rest/api/content/${page.id}/label`, [{ prefix: 'global', name: 'decision' }]);
      log(`  labelled ${p.title}`);
    }
  }
}

// ---- Jira ----
async function seedJira() {
  log(`\nJira project ${JIRA_PROJECT_KEY}`);
  const existing = await api('GET', `/rest/api/3/project/${JIRA_PROJECT_KEY}`, null, { allow404: true });
  if (existing) log('  project exists');
  else if (write(`create project ${JIRA_PROJECT_KEY}`)) {
    const me = await api('GET', '/rest/api/3/myself');
    await api('POST', '/rest/api/3/project', {
      key: JIRA_PROJECT_KEY,
      name: 'Voxa',
      projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-agility-kanban', // team-managed Kanban
      leadAccountId: me.accountId,
      assigneeType: 'UNASSIGNED',
    });
    log('  created project');
  }
  if (!existing && DRY) return;

  // Each seeded issue carries a label "dg-<ticketId>", which is how we know it's already there.
  const have = new Set();
  let token;
  do {
    const q = new URLSearchParams({ jql: `project = ${JIRA_PROJECT_KEY} AND labels = dg-seed`, fields: 'labels', maxResults: '100' });
    if (token) q.set('nextPageToken', token);
    const r = await api('GET', `/rest/api/3/search/jql?${q}`);
    r.issues.forEach((i) => i.fields.labels.forEach((l) => have.add(l)));
    token = r.nextPageToken;
  } while (token);

  const dev = JSON.parse(readFileSync(path.join(root, 'eval/dev.json'), 'utf8')).tickets;
  for (const id of SAMPLE_TICKETS) {
    const t = dev.find((x) => x.id === id);
    if (!t) throw new Error(`${id} not in eval/dev.json`);
    if (have.has(`dg-${id}`)) { log(`  exists   ${id}  ${t.summary}`); continue; }
    if (!write(`create issue ${id}: ${t.summary}`)) continue;
    const r = await api('POST', '/rest/api/3/issue', {
      fields: {
        project: { key: JIRA_PROJECT_KEY },
        issuetype: { name: 'Task' },
        summary: t.summary,
        labels: ['dg-seed', `dg-${id}`],
      },
    });
    log(`  created  ${r.key}  ${t.summary}  (expected ${t.expected})`);
  }
  for (const t of EXTRA_TICKETS) {
    if (have.has(`dg-${t.id}`)) { log(`  exists   ${t.id}  ${t.summary}`); continue; }
    if (!write(`create issue ${t.id}: ${t.summary}`)) continue;
    const r = await api('POST', '/rest/api/3/issue', {
      fields: { project: { key: JIRA_PROJECT_KEY }, issuetype: { name: 'Task' }, summary: t.summary, labels: ['dg-seed', `dg-${t.id}`] },
    });
    log(`  created  ${r.key}  ${t.summary}  (demo, expected CONTRADICTS DEC-1)`);
  }
}

try {
  await seedConfluence();
  await seedJira();
  log(`\nDone${DRY ? ' (dry run)' : ''}.`);
  log(`  Pages:  ${SITE}/wiki/spaces/${CONFLUENCE_SPACE_KEY}`);
  log(`  Issues: ${SITE}/jira/software/projects/${JIRA_PROJECT_KEY}/boards`);
} catch (e) {
  console.error('\nSeed failed:', e.message);
  process.exit(1);
}
