// Index page body, shared by the Jira Apps-menu page (jira:globalPage) and the global:ui page.
// UI Kit components only. Everything per decision is already filtered to what this viewer can open;
// ticket chips are drawn only for tickets one batched Jira search, run as the viewer, returned.
import React, { useState, useEffect } from 'react';
import { Text, Heading, Button, ButtonGroup, Stack, Inline, Box, Link, Image, Textfield, DynamicTable, CodeBlock, SectionMessage, Icon, Pressable, useProductContext, xcss } from '@forge/react';
import { invoke, requestJira } from '@forge/bridge';
import { readableTime } from '../../../../src/check/freshness.js';
import { visibleMarks } from '../../../../src/check/overview.js';

const panel = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.xlarge', padding: 'space.300' });
const card = { borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.xlarge', padding: 'space.300' };
const wide = xcss({ ...card, width: '64%' });
const narrow = xcss({ ...card, width: '36%' });
const statCard = xcss({ ...card, padding: 'space.200', width: '25%' });
const stripDark = xcss({ backgroundColor: 'color.background.accent.blue.subtler', borderRadius: 'radius.xlarge', paddingBlock: 'space.300', paddingInline: 'space.400' });
const strip = xcss({ backgroundColor: 'color.background.brand.boldest', borderRadius: 'radius.xlarge', paddingBlock: 'space.300', paddingInline: 'space.400' });
const lightButton = (dark) => xcss({ backgroundColor: dark ? 'color.background.brand.boldest' : 'elevation.surface', borderColor: 'color.border.bold', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.medium', paddingBlock: 'space.075', paddingInline: 'space.150' });
const rowBox = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.large', padding: 'space.200' });
const DOT = { red: 'color.background.accent.red.bolder', green: 'color.background.accent.green.bolder', purple: 'color.background.accent.purple.bolder', grey: 'color.background.accent.gray.bolder' };
const dot = (c) => xcss({ width: 'size.100', height: 'size.100', borderRadius: 'radius.full', backgroundColor: DOT[c] });

const LABEL = { outdated: 'Outdated', followed: 'Still valid', exception: 'Approved exception', notReviewed: 'Not reviewed yet' };
const BY_LABEL = { Outdated: 'outdated', 'Still valid': 'followed', 'Approved exception': 'exception', 'Not reviewed': 'notReviewed' };
const KEYS = ['outdated', 'followed', 'exception', 'notReviewed'];
const REQUIRED = [['installed', 'Installed'], ['decisions', 'Decisions added'], ['alert', 'First alert seen'], ['review', 'First alert reviewed']];
const TEMPLATE = 'Title: DEC-1: <short title>\nStatus: ACTIVE\nOwner: <name>\nDate: YYYY-MM-DD\nComponent: <area>\nScope: <where it applies>\nChosen: <option>\nRejected options:\n- <option> (<reason>)\n\nContext: <why>';
const STEPS = [
  ['Record a decision', 'A Confluence page with the label "decision".'],
  ['Work is checked', 'Jira tickets, coding agents and Rovo are compared with it.'],
  ['Conflicts are flagged', 'A warning appears on the ticket. Someone reviews it.'],
  ['Decisions stay current', 'Often challenged? Draft a replacement here.'],
];
const FILTERS = [['all', 'All'], ['pressure', 'Under pressure'], ['inactive', 'Superseded or under review']];
const rel = (iso) => readableTime(iso).split(' (')[0];
const Muted = ({ children }) => <Text color="color.text.subtle">{children}</Text>;
const Row = ({ label, value }) => <Inline spread="space-between" alignBlock="center"><Muted>{label}</Muted><Text weight="bold">{String(value)}</Text></Inline>;

const Chip = ({ m, type }) => {
  const k = m.verdict || 'notReviewed';
  return (
    <Inline space="space.075" alignBlock="center">
      {type?.iconUrl && <Image src={type.iconUrl} alt={type.name || 'Issue'} height="16px" width="16px" />}
      <Link href={`/browse/${m.key}`}>{m.key}</Link>
      <Muted>{`· ${LABEL[k]}`}</Muted>
    </Inline>
  );
};

const Attention = ({ s, types, visibleKeys, openDraft, setOpenDraft }) => {
  if (!s.pressure.length) return <Muted>No decision was challenged in the last 30 days. When a Jira ticket conflicts with one, it appears here.</Muted>;
  const ownerOf = (p) => s.rows.find((r) => r.url && r.url === p.url)?.owner || null;
  return (
    <Stack space="space.100">
      {s.pressure.map((p) => {
        const out = p.reviews.outdated;
        const owner = ownerOf(p);
        const sentence = `${p.conflicts ? `Challenged ${p.conflicts} time${p.conflicts === 1 ? '' : 's'} this month.` : 'No new conflicts this month.'}${out ? ` ${out} reviewer${out === 1 ? '' : 's'} said it looks out of date.` : ' Not reviewed yet.'}${owner ? ` Owner: ${owner.replace(/\.$/, '')}.` : ''}`;
        const revisit = p.signal === 'Revisit';
        const chips = visibleMarks(p.marks || [], visibleKeys);
        const title = `${p.id} ${p.title}`;
        return (
          <Box key={p.id} xcss={rowBox}>
            <Stack space="space.050">
              <Inline spread="space-between" alignBlock="center" shouldWrap>
                {p.url ? <Link href={p.url} openNewTab>{title}</Link> : <Text weight="bold">{title}</Text>}
                <Inline space="space.075" alignBlock="center">
                  <Box xcss={dot(revisit ? 'red' : 'grey')} />
                  {revisit ? <Text color="color.text.danger" weight="bold">Likely out of date</Text> : <Muted>Waiting for review</Muted>}
                </Inline>
              </Inline>
              <Muted>{sentence}</Muted>
              <Inline spread="space-between" alignBlock="end" space="space.200">
                <Inline space="space.200" shouldWrap>{chips.map((m) => <Chip key={m.key} m={m} type={types[m.key]} />)}</Inline>
                {revisit && p.draft && <Button appearance="primary" onClick={() => setOpenDraft(openDraft === p.id ? null : p.id)}>{openDraft === p.id ? 'Hide draft' : 'Draft replacement'}</Button>}
              </Inline>
              {openDraft === p.id && p.draft && (
                <Stack space="space.100">
                  <Muted>Paste into a new Confluence page, fill in the placeholders, and add the label "decision". Nothing has been written. Select the text to copy it.</Muted>
                  <CodeBlock text={p.draft} language="text" />
                </Stack>
              )}
            </Stack>
          </Box>
        );
      })}
    </Stack>
  );
};

// Empty state: the four setup steps instead of Needs attention.
const Setup = ({ s }) => {
  const done = (id) => !!s.checklist.steps.find((x) => x.id === id)?.done;
  const needTemplate = s.checklist.steps.find((x) => x.id === 'decisions')?.howTemplate;
  const [how, setHow] = useState(false);
  return (
    <Stack space="space.150">
      <Inline space="space.200" shouldWrap>
        {STEPS.map(([t, d], i) => (
          <Stack key={t} space="space.050">
            <Text weight="bold">{`${i + 1}. ${t}`}</Text>
            <Muted>{d}</Muted>
          </Stack>
        ))}
      </Inline>
      <Muted>You can also ask Rovo. Open Ask Rovo, choose Decision Guard, and describe a planned change.</Muted>
      <Stack space="space.050">{REQUIRED.map(([id, t]) => <Text key={id}>{`${done(id) ? '[x]' : '[ ]'} ${t}`}</Text>)}</Stack>
      {needTemplate && <Inline><Button appearance="subtle" onClick={() => setHow(!how)}>{how ? 'Hide the template' : 'What does a decision page look like?'}</Button></Inline>}
      {how && <CodeBlock text={TEMPLATE} language="text" />}
    </Stack>
  );
};

const iconTile = (bg) => xcss({ backgroundColor: bg, borderRadius: 'radius.large', padding: 'space.100' });
const Stat = ({ value, label, glyph, bg }) => (
  <Inline space="space.150" alignBlock="center">
    <Box xcss={iconTile(bg)}><Icon glyph={glyph} label="" size="medium" /></Box>
    <Stack space="space.0">
      <Heading size="medium">{String(value)}</Heading>
      <Muted>{label}</Muted>
    </Stack>
  </Inline>
);

const Overview = ({ s, dark }) => {
  const tone = dark ? 'subtle' : 'subtlest';
  const h = s.health;
  const reviewed = Math.round(h.coverage.ratio * h.reviewable);
  const withAlerts = s.rows.filter((r) => r.conflicts > 0 || r.reminders > 0).length; // decisions with at least one alert in 30 days
  const cellOf = (value, label, glyph, bg) => <Box xcss={statCard}><Stat value={value} label={label} glyph={glyph} bg={bg} /></Box>;
  return (
    <Inline space="space.200" alignBlock="stretch">
      {cellOf(h.decisions.value, 'Decisions', 'page', `color.background.accent.blue.${tone}`)}{cellOf(withAlerts, 'Under pressure', 'warning', `color.background.accent.orange.${tone}`)}
      {cellOf(h.alerts, 'Alerts, 30 days', 'notification', `color.background.accent.purple.${tone}`)}{cellOf(h.reviewable ? `${reviewed} of ${h.reviewable}` : '0', 'Reviewed', 'check-circle', `color.background.accent.green.${tone}`)}
    </Inline>
  );
};

// The chart's own legend names each category with its count, e.g. "Outdated (2)".
const VERDICT_BG = { Outdated: 'color.background.accent.red.bolder', 'Still valid': 'color.background.accent.green.bolder', 'Approved exception': 'color.background.accent.purple.bolder', 'Not reviewed': 'color.background.accent.gray.subtle' };
const barTrack = xcss({ backgroundColor: 'color.background.neutral', borderRadius: 'radius.small', height: '16px', width: '100%' });
const legendDot = (bg) => xcss({ backgroundColor: bg, borderRadius: 'radius.small', width: '12px', height: '12px' });

// Styled like Atlassian's own usage page: big "N of M" on the right, one stacked bar, a legend with counts.
const Reviewers = ({ s }) => {
  const c = Object.fromEntries(s.health.donut.map((d) => [BY_LABEL[d.label], d.value]));
  const n = KEYS.reduce((a, k) => a + c[k], 0);
  const reviewed = n - c.notReviewed;
  const parts = s.health.donut.filter((d) => d.value > 0);
  const say = !n ? 'No alerts in the last 30 days, so there is nothing to review yet.'
    : c.outdated ? `${c.outdated} of ${n} alerts were judged out of date. Those decisions may need updating.`
    : c.notReviewed === n ? 'None of these alerts has been reviewed yet. Open a flagged ticket and choose a verdict.' : 'No alert has been judged out of date.';
  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="start">
        <Stack space="space.050">
          <Heading size="small">What reviewers said</Heading>
          <Muted>Ticket alerts, last 30 days</Muted>
        </Stack>
        <Heading size="large">{n ? `${reviewed} of ${n}` : '0'}</Heading>
      </Inline>
      <Box xcss={barTrack}>
        <Inline space="space.0">{parts.map((d) => <Box key={d.label} xcss={xcss({ backgroundColor: VERDICT_BG[d.label], height: '16px', width: `${(d.value / n) * 100}%` })} />)}</Inline>
      </Box>
      <Stack space="space.100">
        {s.health.donut.map((d) => (
          <Inline key={d.label} spread="space-between" alignBlock="baseline">
            <Inline space="space.100" alignBlock="baseline"><Box xcss={legendDot(VERDICT_BG[d.label])} /><Text weight="medium">{d.label}</Text></Inline>
            <Text weight="bold">{String(d.value)}</Text>
          </Inline>
        ))}
      </Stack>
      <Muted>{say}</Muted>
    </Stack>
  );
};

const head = { cells: [
  { key: 'd', width: 36, content: 'Decision' }, { key: 's', width: 14, content: 'Status' }, { key: 'o', width: 18, content: 'Owner' },
  { key: 'c', width: 12, content: 'Conflicts' }, { key: 'l', width: 20, content: 'Last changed' },
] };

export const IndexBody = () => {
  const ctx = useProductContext();
  const dark = ctx?.theme?.colorMode === 'dark';
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [openDraft, setOpenDraft] = useState(null);
  const [types, setTypes] = useState({});
  const [visibleKeys, setVisibleKeys] = useState(null);

  // One batched Jira search as the signed-in user: it returns only tickets they can open, and their issue types.
  // If the search fails, no chips (fail closed).
  const loadTypes = async (data) => {
    const keys = [...new Set((data.pressure || []).flatMap((p) => (p.marks || []).map((m) => m.key)))].filter((k) => /^[A-Z][A-Z0-9_]*-\d+$/.test(k));
    if (!keys.length) { setVisibleKeys(new Set()); return; }
    try {
      const res = await requestJira(`/rest/api/3/search/jql?jql=${encodeURIComponent(`key in (${keys.join(',')})`)}&fields=issuetype&maxResults=100`);
      if (!res.ok) { setVisibleKeys(null); return; }
      const found = (await res.json()).issues || [];
      setVisibleKeys(new Set(found.map((i) => i.key)));
      setTypes(Object.fromEntries(found.map((i) => [i.key, { iconUrl: i.fields?.issuetype?.iconUrl, name: i.fields?.issuetype?.name }])));
    } catch { setVisibleKeys(null); }
  };
  const load = () => invoke('indexStatus').then((d) => { setS(d); loadTypes(d); });

  useEffect(() => { load(); }, []);
  // While a rebuild is running across invocations, keep the "Indexing: N of M" line current.
  useEffect(() => {
    if (!s?.freshness?.startsWith('Indexing')) return undefined;
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [s?.freshness]);

  const reindex = async () => {
    setBusy(true);
    const r = await invoke('reindex');
    setNote(r.queued ? null : r.message);
    setTimeout(() => { load(); setBusy(false); }, r.queued ? 8000 : 0); // the rebuild runs in the background queue
  };

  if (!s) return <Text>Loading...</Text>;
  const setupNeeded = String(s.health.decisions.value) === '0'; // only a site with no decisions sees the setup guide
  const needle = q.trim().toLowerCase();
  const list = s.rows.filter((r) => (filter === 'all' || (filter === 'pressure' && r.conflicts > 0) || (filter === 'inactive' && r.statusLabel !== 'Active'))
    && (!needle || `${r.title} ${r.owner || ''}`.toLowerCase().includes(needle)));
  const rows = list.map((r) => ({
    key: r.pageId,
    cells: [
      { content: r.url ? <Link href={r.url} openNewTab>{r.title}</Link> : r.title },
      { content: r.status === 'malformed' || r.status === 'failed' ? <Text color="color.text.danger">{r.statusLabel}</Text> : <Muted>{r.statusLabel}</Muted> },
      { content: r.owner || '' },
      { content: r.conflicts === null ? '' : String(r.conflicts) },
      { content: rel(r.indexedAt) },
    ],
  }));
  const broken = s.malformed + s.failed;

  const onStrip = dark ? 'color.text' : 'color.text.inverse';
  const btnText = dark ? 'color.text.inverse' : 'color.text';
  const pressured = s.rows.filter((r) => r.conflicts > 0 || r.reminders > 0).length;
  const headline = pressured ? `${pressured} decision${pressured === 1 ? ' needs' : 's need'} your attention` : 'Your team is working in line with its decisions';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <Stack space="space.300">
      <Box xcss={dark ? stripDark : strip}>
        <Inline spread="space-between" alignBlock="center" shouldWrap space="space.200">
          <Stack space="space.075">
            <Heading size="medium" color={onStrip}>{headline}</Heading>
            <Text color={onStrip}>Warns when new Jira work, coding agents or Rovo go against a decision recorded in Confluence.</Text>
            <Text color={onStrip}>{`${today} · ${s.freshness.replace(/^Decisions last synced /, 'Synced ')}${broken > 0 ? ` · ${broken} page${broken === 1 ? '' : 's'} need fixing` : ''}`}</Text>
          </Stack>
          <Inline space="space.150">
            <Pressable xcss={lightButton(dark)} onClick={load}><Text weight="medium" color={btnText}>Refresh</Text></Pressable>
            {s.isAdmin && <Pressable xcss={lightButton(dark)} onClick={reindex} isDisabled={busy}><Text weight="medium" color={btnText}>{busy ? 'Re-indexing...' : 'Re-index'}</Text></Pressable>}
          </Inline>
        </Inline>
      </Box>
      {note && <Muted>{note}</Muted>}
      {s.sample && <SectionMessage appearance="information"><Text>{s.banner}</Text></SectionMessage>}
      {s.unchecked ? <Text>Could not check your Confluence permissions, so no decisions are listed. Try Refresh.</Text> : (
        <>
          <Overview s={s} dark={dark} />
          <Inline space="space.200" alignBlock="start">
            <Box xcss={wide}>
              <Stack space="space.150">
                <Heading size="small">{setupNeeded ? 'How Decision Guard works' : 'Needs attention'}</Heading>
                {setupNeeded ? <Setup s={s} /> : <Attention s={s} types={types} visibleKeys={visibleKeys} openDraft={openDraft} setOpenDraft={setOpenDraft} />}
              </Stack>
            </Box>
            <Box xcss={narrow}>
              <Stack space="space.150">
                <Reviewers s={s} />
              </Stack>
            </Box>
          </Inline>
          <Box xcss={panel}>
            <Stack space="space.150">
              <Heading size="small">All decisions</Heading>
              <Inline spread="space-between" alignBlock="center" shouldWrap space="space.150">
                <ButtonGroup>{FILTERS.map(([f, t]) => <Button key={f} appearance={filter === f ? 'primary' : 'default'} onClick={() => setFilter(f)}>{t}</Button>)}</ButtonGroup>
                <Textfield placeholder="Search decisions or owners" aria-label="Search decisions or owners" value={q} onChange={(e) => setQ(e.target.value)} />
              </Inline>
              {rows.length ? <DynamicTable head={head} rows={rows} /> : <Muted>{s.rows.length ? 'No decisions match. Clear the search or pick another filter.' : 'No decision pages yet. Create a Confluence page with the label "decision". Until then the panel uses sample decisions.'}</Muted>}
              <Muted>{`Showing ${list.length} of ${s.rows.length}, most challenged first.${s.hidden > 0 ? ' Others are hidden by your Confluence permissions.' : ''}`}</Muted>
            </Stack>
          </Box>
        </>
      )}
      <Muted>Read-only. You only see decisions you can open in Confluence.</Muted>
    </Stack>
  );
};
