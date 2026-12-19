// Decision health page (Forge Custom UI), following Atlassian Design System and Forge patterns.
// Data comes from the existing indexStatus and reindex resolvers and is already filtered to what this viewer
// can open. No inline styles or scripts (content security policy): colours and states are classes.
import React from 'react';
import { createRoot } from 'react-dom/client';
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import { Checkbox } from '@atlaskit/checkbox';
import { invoke, view, router, requestJira, Modal } from '@forge/bridge';
import { readableTime } from '../../../../src/check/freshness.js';
import { visibleMarks } from '../../../../src/check/overview.js';

const root = document.getElementById('root');
const state = { types: {}, visibleKeys: null, s: null, busy: false, note: null,  pick: null, filter: 'all', q: '' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rel = (iso) => readableTime(iso).split(' (')[0];
const KEYS = ['outdated', 'followed', 'exception', 'notReviewed'];
const LABEL = { outdated: 'Outdated', followed: 'Still valid', exception: 'Approved exception', notReviewed: 'Not reviewed yet' };
const BY_LABEL = { Outdated: 'outdated', 'Still valid': 'followed', 'Approved exception': 'exception', 'Not reviewed': 'notReviewed' };
const STEP_TEXT = { installed: 'Install Decision Guard', decisions: 'Add your decisions', alert: 'See your first alert', review: 'Review an alert', agent: 'Ask the Rovo agent (optional)' };
const TEMPLATE = 'Title: DEC-1: <short title>\nStatus: ACTIVE\nOwner: <name>\nDate: YYYY-MM-DD\nComponent: <area>\nScope: <where it applies>\nChosen: <option>\nRejected options:\n- <option> (<reason>)\n\nContext: <why>';

const flowIcon = {
  record: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="9" y="5" width="22" height="30" rx="3" fill="var(--card)" stroke="var(--accent)" stroke-width="2"/><path d="M14 13h12M14 19h12M14 25h7" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4l13 5v10c0 8-6 14-13 17C13 33 7 27 7 19V9z" fill="var(--card)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/><path d="M14 20l4 4 8-8" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  flag: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 6L35 32H5z" fill="var(--card)" stroke="var(--out)" stroke-width="2" stroke-linejoin="round"/><path d="M20 15v8" stroke="var(--out)" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="27.5" r="1.5" fill="var(--out)"/></svg>',
  renew: '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M31 15a12 12 0 1 0 1 9" fill="none" stroke="var(--ok)" stroke-width="2" stroke-linecap="round"/><path d="M32 7v8h-8" fill="none" stroke="var(--ok)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrow: '<svg viewBox="0 0 24 12"><path d="M0 6h20M15 1l5 5-5 5" fill="none" stroke="var(--faint)" stroke-width="1.5"/></svg>',
};

// Atlassian Design System components are mounted into marked placeholders after each render.
// <span data-ads="button" data-appearance="primary" data-act="x">Label</span>; clicks bubble to the delegated handler.
let islands = [];
const unmountIslands = () => { islands.forEach((r) => r.unmount()); islands = []; };
const mountIslands = () => {
  root.querySelectorAll('[data-ads]').forEach((el) => {
    const r = createRoot(el);
    const label = el.dataset.label;
    if (el.dataset.ads === 'button') r.render(<Button appearance={el.dataset.appearance || 'default'} spacing="compact" isDisabled={el.dataset.disabled === 'true'}>{label}</Button>);
    else if (el.dataset.ads === 'heading') r.render(<Heading size="small" as="h2" id={el.dataset.hid}>{label}</Heading>);
    else if (el.dataset.ads === 'checkbox') r.render(<Checkbox isChecked={el.dataset.checked === 'true'} isDisabled label={label} onChange={() => {}} />);
    islands.push(r);
  });
};
const btn = (act, label, extra = '') => `<span data-ads="button" data-act="${act}" data-label="${esc(label)}" ${extra}></span>`;
const h2 = (id, label) => `<span data-ads="heading" data-hid="${id}" data-label="${esc(label)}"></span>`;

const counts = (s) => Object.fromEntries(s.health.donut.map((d) => [BY_LABEL[d.label], d.value]));
const total = (c) => KEYS.reduce((a, k) => a + c[k], 0);

const header = (s) => {
  const t = s.freshness.replace(/^Decisions last synced /, 'Synced ');
  const kind = s.freshness.startsWith('Indexing') ? 'warn' : /fail|error|could not/i.test(s.freshness) ? 'bad' : '';
  const detail = `Last indexed ${readableTime(s.lastIndexedAt)}. ${s.rebuild?.finishedAt ? `Last full rebuild ${readableTime(s.rebuild.finishedAt)}.` : 'The first full rebuild has not finished yet.'}`;
  const broken = s.malformed + s.failed;
  return `<header class="head"><p class="sub">Team decisions from Confluence, checked against new Jira work, coding agents and Rovo.</p>
    <div class="actions"><span class="sync" title="${esc(detail)}"><i class="${kind}"></i>${esc(t)}</span>${broken ? `<span class="tag pill-bad">${broken} page${broken === 1 ? '' : 's'} need fixing</span>` : ''}
    ${btn('refresh', 'Refresh')}<span title="${s.isAdmin ? 'Read every decision page again.' : 'Only Jira site admins can re-index.'}">${btn('reindex', state.busy ? 'Re-indexing...' : 'Re-index', `data-disabled="${state.busy || !s.isAdmin}"`)}</span></div></header>`;
};

const ownerName = (n) => esc(String(n).replace(/\.$/, ''));
const ownerOf = (s, p) => s.rows.find((r) => r.url && r.url === p.url)?.owner || null;
const attention = (s) => {
  const items = s.pressure.map((p) => {
    const out = p.reviews.outdated;
    const first = p.conflicts ? `Challenged ${p.conflicts} time${p.conflicts === 1 ? '' : 's'} this month.` : 'No new conflicts this month.';
    const second = out ? ` ${out} reviewer${out === 1 ? '' : 's'} said it looks out of date.` : ' Not reviewed yet.';
    const owner = ownerOf(s, p);
    const revisit = p.signal === 'Revisit';
    const tks = visibleMarks(p.marks || [], state.visibleKeys).map((m) => { const k = m.verdict || 'notReviewed'; const t = state.types[m.key]; return `<a class="tk ${state.pick === k ? 'on' : ''}" href="/browse/${esc(m.key)}" data-issue="${esc(m.key)}" data-v-chip="${k}" title="${esc(`${m.key}${t?.name ? ` (${t.name})` : ''}, ${m.daysAgo === 0 ? 'today' : `${m.daysAgo} day${m.daysAgo === 1 ? '' : 's'} ago`}. Click to open.`)}">${t?.iconUrl ? `<img class="ti" src="${esc(t.iconUrl)}" alt="${esc(t.name || 'Issue')}" width="16" height="16">` : ''}${esc(m.key)} · ${LABEL[k]}</a>`; }).join('');
    const name = `${esc(p.id)} ${esc(p.title)}`;
    return `<div class="item ${revisit ? 'revisit' : ''}"><div class="item-body"><strong>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${name}</a>` : name}</strong><p>${first}${second}</p>${owner ? `<p class="own">Owner ${ownerName(owner)}</p>` : ''}${tks ? `<div class="tickets">${tks}</div>` : ''}</div>
      <div class="item-end"><span class="status"><i class="dot ${revisit ? 'red' : 'grey'}"></i>${revisit ? 'Likely out of date' : 'Waiting for review'}</span>${revisit && p.draft ? `<span data-ads="button" data-appearance="primary" data-draft="${esc(p.id)}" data-label="Draft replacement"></span>` : ''}</div></div>`;
  }).join('');
  return `<section class="card" aria-labelledby="attTitle"><div class="card-head">${h2('attTitle', 'Needs attention')}<span class="small">Last 30 days</span></div><div class="${state.pick ? 'dim' : ''}">${items}</div>${items ? '' : '<p class="empty">No decision was challenged in the last 30 days. When a Jira ticket conflicts with one, it appears here.</p>'}</section>`;
};

const stats = (s) => {
  const h = s.health, c = h.coverage, reviewed = Math.round(c.ratio * h.alerts);
  const withAlerts = s.rows.filter((r) => r.conflicts > 0 || r.reminders > 0).length; // decisions with at least one alert in 30 days
  const cell = (n, l, hint, alert, tipText) => `<div class="stat" ${tipText ? `title="${esc(tipText)}"` : ''}><b class="${alert ? 'alert' : ''}">${esc(n)}</b><span>${esc(l)}</span><em>${esc(hint)}</em></div>`;
  return `<section class="stats" aria-label="Summary">${[
    cell(h.decisions.value, 'Decisions tracked', 'From Confluence'),
    cell(withAlerts, 'Under pressure', 'Have alerts this month', withAlerts > 0),
    cell(h.alerts, 'Alerts', 'Last 30 days', false, 'Conflicts: new work proposes something a decision rejected. Reminders: new work reopens something already decided.'),
    cell(h.alerts ? `${reviewed} of ${h.alerts}` : '0', 'Alerts reviewed', h.alerts ? `${c.value} have a verdict` : 'No alerts yet'),
  ].join('')}</section>`;
};

const REQUIRED = [['installed', 'Installed'], ['decisions', 'Decisions added'], ['alert', 'First alert seen'], ['review', 'First alert reviewed']];
const guide = (s) => {
  const c = s.checklist, done = (id) => !!c.steps.find((x) => x.id === id)?.done;
  const open = REQUIRED.some(([id]) => !done(id));
  const li = (k, t) => `<li>${flowIcon[k]}<strong>${t[0]}</strong><p>${t[1]}</p></li>`;
  const arrow = `<li class="arrow" aria-hidden="true">${flowIcon.arrow}</li>`;
  const needTemplate = c.steps.find((x) => x.id === 'decisions')?.howTemplate;
  return `<section class="card" aria-labelledby="gTitle"><div class="card-head">${h2('gTitle', 'How Decision Guard works')}</div>
    <ol class="flow">${li('record', ['Record a decision', 'A Confluence page with the label "decision".'])}${arrow}${li('check', ['Work is checked', 'Jira tickets, coding agents and Rovo are compared with it.'])}${arrow}${li('flag', ['Conflicts are flagged', 'A warning appears on the ticket. Someone reviews it.'])}${arrow}${li('renew', ['Decisions stay current', 'Often challenged? Draft a replacement here.'])}</ol>
    <p class="guide-note">You can also ask Rovo. Open Ask Rovo, choose Decision Guard, and describe a planned change.</p>
    ${open ? `<div class="setup">${REQUIRED.map(([id, t]) => `<span data-ads="checkbox" data-checked="${done(id)}" data-label="${t}"></span>`).join('')}</div>` : ''}
    ${open && needTemplate ? `<details><summary>What a decision page looks like</summary><pre>${esc(TEMPLATE)}</pre></details>` : ''}</section>`;
};

const reviewers = (s) => {
  const c = counts(s), n = total(c), C = 2 * Math.PI * 15.9;
  let off = 0;
  const live = KEYS.filter((k) => c[k]);
  const arcs = live.map((k) => {
    const len = (c[k] / n) * C, gap = live.length > 1 ? 0.6 : 0;
    const el = `<circle class="dn-${k} ${state.pick && state.pick !== k ? 'faded' : ''}" data-v="${k}" cx="21" cy="21" r="15.9" stroke-dasharray="${len - gap} ${C - len + gap}" stroke-dashoffset="${-off}"/>`;
    off += len;
    return el;
  }).join('');
  const k = state.pick;
  const centre = k ? [`${Math.round((c[k] / n) * 100)}%`, LABEL[k].toLowerCase()] : [String(n), 'alerts this month'];
  const say = !n ? 'No alerts in the last 30 days, so there is nothing to review yet. When a ticket is flagged, reviewers choose a verdict on it.'
    : k ? `${c[k]} of ${n} alerts: ${LABEL[k].toLowerCase()}.`
      : c.outdated ? `${c.outdated} of ${n} alerts were judged out of date. Those decisions may need updating.` : 'No alert has been judged out of date.';
  return `<section class="card" id="rev" aria-labelledby="vTitle"><div class="card-head">${h2('vTitle', 'What reviewers said')}<span class="small">Last 30 days</span></div>
    <div class="donut-wrap"><div class="donut"><svg viewBox="0 0 42 42" aria-hidden="true"><circle class="dn-track" cx="21" cy="21" r="15.9"/>${arcs}</svg><div class="center"><b>${esc(centre[0])}</b><span>${esc(centre[1])}</span></div></div>
    <ul class="vlist">${KEYS.map((x) => `<li><button aria-pressed="${state.pick === x}" data-v="${x}"><span><i class="dot c-${x}"></i>${LABEL[x]}</span><b>${c[x]}</b></button></li>`).join('')}</ul></div>
    <p class="say">${esc(say)}</p></section>`;
};

const tag = (r) => {
  if (r.status === 'malformed' || r.status === 'failed') return `<span class="tag pill-bad" title="${esc(r.error || r.statusLabel)}">${esc(r.statusLabel)}</span>`;
  if (r.statusLabel === 'Active') return '<span class="sub">Active</span>';
  return `<span class="tag ${r.statusLabel === 'Superseded' ? 'superseded' : 'review'}">${esc(r.statusLabel)}</span>`;
};
const table = (s) => {
  const q = state.q.trim().toLowerCase();
  const list = s.rows.filter((r) => (state.filter === 'all' || (state.filter === 'pressure' && r.conflicts > 0) || (state.filter === 'inactive' && r.statusLabel !== 'Active'))
    && (!q || `${r.title} ${r.owner || ''}`.toLowerCase().includes(q)));
  const rows = list.map((r) => `<tr><td>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title)}</td><td>${tag(r)}</td><td class="col-owner">${r.owner ? ownerName(r.owner) : ''}</td><td class="num ${r.conflicts ? '' : 'zero'}">${r.conflicts ?? ''}</td><td class="col-changed sub" title="${esc(readableTime(r.indexedAt))}">${esc(rel(r.indexedAt))}</td></tr>`).join('');
  const chip = (f, t) => `<button aria-pressed="${state.filter === f}" data-f="${f}">${t}</button>`;
  return `<section class="card" aria-labelledby="allTitle"><div class="card-head">${h2('allTitle', 'All decisions')}</div>
    <div class="tools"><div class="chips">${chip('all', 'All')}${chip('pressure', 'Under pressure')}${chip('inactive', 'Superseded or under review')}</div>
    <input type="search" id="q" value="${esc(state.q)}" placeholder="Search decisions or owners" aria-label="Search decisions or owners"></div>
    <table><colgroup><col class="col-decision"><col class="col-status"><col class="col-owner"><col class="col-num"><col class="col-changed"></colgroup>
    <thead><tr><th>Decision</th><th>Status</th><th class="col-owner">Owner</th><th class="num" title="New work proposes something a decision rejected.">Conflicts</th><th class="col-changed">Last changed</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="sub">${s.rows.length ? 'No decisions match. Clear the search or pick another filter.' : 'No decision pages yet. Create a Confluence page with the label "decision" using the template under How Decision Guard works. Until then the panel uses sample decisions.'}</td></tr>`}</tbody></table>
    <p class="small foot">Showing ${list.length} of ${s.rows.length}, most challenged first.${s.hidden > 0 ? ' Others are hidden by your Confluence permissions.' : ''}</p></section>`;
};

function render() {
  const s = state.s;
  if (!s) { root.textContent = 'Loading...'; return; }
  const focus = document.activeElement?.id === 'q';
  unmountIslands();
  root.innerHTML = `${header(s)}${state.note ? `<p class="small note">${esc(state.note)}</p>` : ''}${s.sample ? `<p class="sample"><strong>Sample decisions.</strong> ${esc(s.banner)}</p>` : ''}
    ${s.unchecked ? '<p class="empty">Could not check your Confluence permissions, so no decisions are listed. Try Refresh.</p>'
    : `<div class="main">${attention(s)}${stats(s)}${guide(s)}${reviewers(s)}</div>${table(s)}`}
    <p class="small foot">Read-only. You only see decisions you can open in Confluence.</p>`;
  mountIslands();
  if (focus) { const q = document.getElementById('q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}

// One batched Jira search as the signed-in user: it returns only tickets they can open, and their issue types.
// Chips are drawn for exactly those tickets. If the search fails, no chips (fail closed).
async function loadTypes() {
  const keys = [...new Set((state.s?.pressure || []).flatMap((p) => (p.marks || []).map((m) => m.key)))].filter((k) => /^[A-Z][A-Z0-9_]*-\d+$/.test(k));
  if (!keys.length) { state.visibleKeys = new Set(); return; }
  try {
    const res = await requestJira(`/rest/api/3/search/jql?jql=${encodeURIComponent(`key in (${keys.join(',')})`)}&fields=issuetype&maxResults=100`);
    if (!res.ok) { state.visibleKeys = null; return; }
    state.visibleKeys = new Set();
    for (const i of (await res.json()).issues || []) { state.visibleKeys.add(i.key); state.types[i.key] = { iconUrl: i.fields?.issuetype?.iconUrl, name: i.fields?.issuetype?.name }; }
    render();
  } catch { state.visibleKeys = null; }
}
const load = async () => { state.s = await invoke('indexStatus'); render(); loadTypes(); };

root.addEventListener('click', async (e) => {
  const iss = e.target.closest('[data-issue]');
  if (iss) { e.preventDefault(); router.open(`/browse/${iss.dataset.issue}`); return; }
  const d = e.target.closest('[data-draft]');
  if (d) { new Modal({ resource: 'index-custom', size: 'fullscreen', context: { decisionId: d.dataset.draft }, closeOnEscape: true }).open(); return; }
  const v = e.target.closest('[data-v]');
  if (v) { state.pick = state.pick === v.dataset.v ? null : v.dataset.v; render(); return; }
  const f = e.target.closest('[data-f]');
  if (f) { state.filter = f.dataset.f; render(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const a = b.dataset.act;
  if (a === 'refresh') await load();
  else if (a === 'reindex') {
    state.busy = true; render();
    const r = await invoke('reindex');
    state.note = r.queued ? null : r.message;
    setTimeout(async () => { await load(); state.busy = false; render(); }, r.queued ? 8000 : 0); // the rebuild runs in the background queue
  }
});
root.addEventListener('input', (e) => { if (e.target.id === 'q') { state.q = e.target.value; render(); } });

// Modal view: the same resource, opened with context { decisionId }. Shows the draft and two buttons.
async function bootModal(decisionId) {
  const status = await invoke('indexStatus');
  const draft = status.pressure.find((p) => p.id === decisionId)?.draft || '';
  const msg = { text: '' };
  root.innerHTML = `<div class="modal"><div class="modal-body">${h2('dTitle', 'Draft a replacement decision')}<p class="sub">Paste into a new Confluence page, fill in the placeholders, and add the label "decision". Nothing has been written.</p><pre id="draft" tabindex="0">${esc(draft || 'This draft is not available any more. Close this and reopen it from the page.')}</pre></div>
    <div class="modal-foot"><span class="small" id="copied" aria-live="polite"></span><span class="spacer"></span>${btn('close', 'Close')}<span data-ads="button" data-appearance="primary" data-act="copy" data-label="Copy draft"></span></div></div>`;
  mountIslands();
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'close') { view.close(); return; }
    const pre = document.getElementById('draft');
    try { await navigator.clipboard.writeText(pre.textContent); msg.text = 'Copied.'; }
    catch {
      const r = document.createRange(); r.selectNodeContents(pre); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      msg.text = 'Selected. Press Cmd+C or Ctrl+C to copy.';
    }
    document.getElementById('copied').textContent = msg.text;
  });
}

setInterval(() => { if (state.s?.freshness?.startsWith('Indexing')) load(); }, 10000);
view.theme.enable().catch(() => {}).finally(async () => {
  const ctx = await view.getContext().catch(() => null);
  const decisionId = ctx?.extension?.modal?.decisionId;
  if (decisionId) bootModal(decisionId); else load();
});
