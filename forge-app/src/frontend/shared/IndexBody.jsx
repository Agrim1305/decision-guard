// Index page body, shared by the Jira Apps-menu page (jira:globalPage) and the global:ui page.
// UI Kit layout primitives only, with xcss space tokens. Everything per decision is already filtered to what
// this viewer can open. Colour is never the only signal: every bar segment and lozenge also has text.
import React, { useState, useEffect } from 'react';
import { Text, Heading, Button, Stack, Inline, Box, Lozenge, DynamicTable, DonutChart, ProgressBar, SectionMessage, Strong, Link, CodeBlock, Tooltip, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import { readableTime } from '../../../../src/check/freshness.js';

const INSTALL_URL = 'https://developer.atlassian.com/console/install/c0ccb3de-0244-442d-9f42-59ae6452bc3f?signature=AYABeK6nwBBYiCp5Vr0fz4%2F0ZM8AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBmQZeqYOkuO%2FtKc8DFc8%2BVAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIKZOxZh8OVHsF0x7QIBEIA7lDGnWkwN6fjkpcQWKR3fkLaScEkacUXFUCGYVD3vKdSv3yyAzMUZmDdyVHSH%2FTTGbfKWYxY5QGLvZScAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHN4mTsr2XE65xSf5l0CNCVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh2ShN1rT2piTInA2AgEQgDuDE4C4j%2FA8XtLrNiIeAtXQLgr33r36LylYozsq1lY%2BwzsPZKJGNgf5fxJeERirDquAozivaCqXwDhEJQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAStEQ%2F815onCW%2BKmiMBChCAAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwUFg9b5fgrqtvuLUACARCAO1fDoI8LIwSMr4SnkTDOQjM%2FQj0a4i%2BTUXSAMvqqAlXAig7PWJw%2B5cRjyknc8lBbJ0KCCQ3%2BgjXNl88VAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKSP8FzfeY4BOg2wWTD2U17%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJiG0rV9ADQaTkjwdg5EYX1GOELDZNZcdIhRks4H%2BuF3XV1eA6%2Bvdxn5R8RjXpmWcGVnW%2FXt%2F0gAo%2FbfjLoN4nnBVA%3D&product=jira&product=confluence';

const SEG = { outdated: 'color.background.accent.red.subtle', exception: 'color.background.accent.blue.subtle', followed: 'color.background.accent.green.subtle', notReviewed: 'color.background.accent.gray.subtler' };
const unit = (key) => xcss({ width: 'size.100', height: 'size.100', borderRadius: 'border.radius', backgroundColor: SEG[key] });
const cardBox = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.200' });
const Muted = ({ children }) => <Text color="color.text.subtle">{children}</Text>;

const Tip = ({ tip, children }) => <Tooltip content={tip}>{children}</Tooltip>;

// Compact review-outcome bar: one square per alert (scaled down past 20), coloured by what reviewers said, with the
// text line under it. Squares have an explicit size, so they always render and wrap instead of widening the table.
const Outcomes = ({ p }) => {
  const r = p.reviews;
  const total = r.outdated + r.exception + r.followed + r.notReviewed;
  const scale = total > 20 ? 20 / total : 1;
  const units = ['outdated', 'exception', 'followed', 'notReviewed'].flatMap((k) => Array.from({ length: r[k] ? Math.max(1, Math.round(r[k] * scale)) : 0 }, (_, i) => ({ k, key: `${k}${i}` })));
  return (
    <Stack space="space.050">
      {units.length > 0 && <Inline space="space.025" shouldWrap>{units.map((u) => <Box key={u.key} xcss={unit(u.k)} />)}</Inline>}
      <Text>{p.outcomes}</Text>
    </Stack>
  );
};

// Health at a glance: what reviewers said (donut + text legend), and three rows with a value and, where it means something, a bar.
const Health = ({ h }) => {
  const parts = h.donut.filter((d) => d.value > 0);
  return (
    <Stack space="space.150">
      <Heading size="medium">Health at a glance</Heading>
      <Inline space="space.300" shouldWrap alignBlock="center">
        <Stack space="space.100">
          <Text weight="bold">What reviewers said (30 days)</Text>
          {parts.length > 0
            ? <DonutChart data={parts} colorAccessor="label" valueAccessor="value" labelAccessor="label" height={160} hideMenu />
            : <Muted>No alerts in the last 30 days, so there is nothing to review yet.</Muted>}
          <Muted>{h.donut.map((d) => `${d.label} ${d.value}`).join(' · ')}</Muted>
        </Stack>
        <Stack space="space.150">
          <Stack space="space.050"><Text><Strong>{h.coverage.label}</Strong> {h.coverage.value} ({h.coverage.context})</Text><ProgressBar value={h.coverage.ratio} ariaLabel="Review coverage" /></Stack>
          <Stack space="space.050"><Text><Strong>{h.decisions.label}</Strong> {h.decisions.value} ({h.decisions.context})</Text><ProgressBar value={h.decisions.ratio} ariaLabel="Active share of decisions" /></Stack>
          <Text><Strong>{h.conflicts.label}</Strong> {h.conflicts.value} ({h.conflicts.context})</Text>
        </Stack>
      </Inline>
    </Stack>
  );
};

const TEMPLATE = `Title: DEC-1: <short title>
Status: ACTIVE
Owner: <name>
Date: YYYY-MM-DD
Component: <area>
Scope: <where it applies>
Chosen: <option>
Rejected options:
- <option> (<reason>)

Context: <why>`;

// Getting started: every step is detected from real data by the server.
const Checklist = ({ c }) => {
  const [how, setHow] = useState(false);
  return (
    <SectionMessage appearance="information" title={`Getting started: ${c.progress}`}>
      <Stack space="space.100">
        {c.steps.map((x) => (
          <Stack key={x.id} space="space.050">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={x.done ? 'success' : 'default'}>{x.done ? 'Done' : x.optional ? 'Optional' : 'To do'}</Lozenge>
              <Text weight="bold">{x.title}</Text>
              {x.howTemplate && <Button spacing="compact" appearance="subtle" onClick={() => setHow(!how)}>{how ? 'Hide' : 'How?'}</Button>}
            </Inline>
            {!x.done && <Muted>{x.detail}</Muted>}
            {x.howTemplate && how && <CodeBlock text={TEMPLATE} language="text" />}
          </Stack>
        ))}
        <Muted>Also needed for coding agents: an admin turns on the tools under Connected apps. <Link href={INSTALL_URL} openNewTab>Install link</Link></Muted>
      </Stack>
    </SectionMessage>
  );
};

const end = (t) => <Text align="end">{t}</Text>;
const pressureHead = { cells: [
  { key: 'd', width: 30, content: 'Decision' },
  { key: 'c', width: 12, content: <Tip tip="New work proposes something a decision rejected."><Text align="end">Conflicts</Text></Tip> },
  { key: 'o', width: 34, content: <Tip tip="What reviewers chose in the last 30 days: outdated, approved exception, still valid, or not reviewed yet."><Text>Review outcomes</Text></Tip> },
  { key: 's', width: 12, content: <Tip tip="Revisit = 2 or more reviewers say the decision is outdated. Watch = challenged but not yet judged outdated."><Text>Signal</Text></Tip> },
  { key: 'a', width: 12, content: 'Action' },
] };

const allHead = { cells: [
  { key: 'd', width: 34, content: 'Decision' }, { key: 's', width: 14, content: 'Status' }, { key: 'o', width: 16, content: 'Owner' },
  { key: 'c', width: 10, content: <Tip tip="New work proposes something a decision rejected."><Text align="end">Conflicts</Text></Tip> },
  { key: 'r', width: 10, content: <Tip tip="New work reopens something already decided."><Text align="end">Reminders</Text></Tip> },
  { key: 'l', width: 16, content: 'Last changed' },
] };

const relative = (iso) => readableTime(iso).split(' (')[0];
const when = (iso) => <Tip tip={readableTime(iso)}><Text>{relative(iso)}</Text></Tip>;
const statusLozenge = (r) => (r.status === 'malformed' || r.status === 'failed'
  ? <Tip tip={r.error || r.statusLabel}><Lozenge appearance="removed">{r.statusLabel}</Lozenge></Tip>
  : <Lozenge appearance={r.statusLabel === 'Under review' ? 'moved' : 'default'}>{r.statusLabel}</Lozenge>);

export const IndexBody = () => {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [guide, setGuide] = useState(null); // null: follow sample mode; true/false: the user chose
  const [draft, setDraft] = useState(null); // decision id whose replacement draft is open
  const load = () => invoke('indexStatus').then(setS);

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

  const problems = s ? s.malformed + s.failed : 0;
  const showGuide = guide ?? (!!s?.sample || !!s?.checklist?.showAtTop);
  const draftText = draft && (s?.pressure.find((p) => p.id === draft)?.draft || null);
  const syncText = s ? s.freshness.replace(/^Decisions last synced /, 'Synced ') : '';
  const syncAppearance = !s ? 'default' : s.freshness.startsWith('Indexing') ? 'moved' : /fail|error|could not/i.test(s.freshness) ? 'removed' : 'success';

  const pressureRows = (s?.pressure || []).map((p) => ({
    key: p.id,
    cells: [
      { content: p.url ? <Link href={p.url} openNewTab>{p.id} {p.title}</Link> : `${p.id} ${p.title}` },
      { content: end(String(p.conflicts)) },
      { content: <Outcomes p={p} /> },
      { content: <Lozenge appearance={p.signal === 'Revisit' ? 'moved' : 'default'}>{p.signal}</Lozenge> },
      { content: p.draft ? <Button spacing="compact" onClick={() => setDraft(draft === p.id ? null : p.id)}>{draft === p.id ? 'Hide' : 'Draft'}</Button> : '' },
    ],
  }));
  const allRows = (s?.rows || []).map((r) => ({
    key: r.pageId,
    cells: [
      { content: r.url ? <Link href={r.url} openNewTab>{r.title}</Link> : r.title },
      { content: statusLozenge(r) },
      { content: r.owner || '' },
      { content: end(r.conflicts === null ? '' : String(r.conflicts)) },
      { content: end(r.reminders === null ? '' : String(r.reminders)) },
      { content: when(r.indexedAt) },
    ],
  }));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="start" shouldWrap space="space.150">
        <Stack space="space.050">
          <Text>Your team's decisions, checked against new work.</Text>
          <Muted>Decision Guard reads decisions your team recorded in Confluence and flags new Jira work that goes against them.</Muted>
        </Stack>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {s && <Tip tip={`Last indexed ${readableTime(s.lastIndexedAt)}. ${s.rebuild?.finishedAt ? `Last full rebuild ${readableTime(s.rebuild.finishedAt)}.` : 'The first full rebuild has not finished yet.'}`}><Lozenge appearance={syncAppearance}>{syncText}</Lozenge></Tip>}
          {problems > 0 && <Lozenge appearance="removed">{`${problems} page${problems === 1 ? '' : 's'} need fixing`}</Lozenge>}
          <Button spacing="compact" appearance="subtle" onClick={() => setGuide(!showGuide)}>Setup guide</Button>
          <Button spacing="compact" onClick={load}>Refresh</Button>
          <Tip tip={s && !s.isAdmin ? 'Only Jira site admins can re-index.' : 'Read every decision page again.'}>
            <Button spacing="compact" onClick={reindex} isDisabled={busy || !s?.isAdmin}>{busy ? 'Re-indexing...' : 'Re-index'}</Button>
          </Tip>
        </Inline>
      </Inline>
      {note && <Text>{note}</Text>}
      {s?.sample && <SectionMessage appearance="information"><Text>{s.banner}</Text></SectionMessage>}
      {showGuide && s && <Checklist c={s.checklist} />}
      {!s && <Text>Loading...</Text>}

      {s && !s.unchecked && (
        <SectionMessage appearance={s.insight.tone} title={s.insight.title}>
          {s.insight.lines.length > 0 && (
            <Stack space="space.100">
              {s.insight.lines.map((l) => (
                <Inline key={l.id} space="space.100" alignBlock="center" shouldWrap>
                  <Text>{l.text}</Text>
                  {l.draft && <Button spacing="compact" onClick={() => setDraft(draft === l.id ? null : l.id)}>{draft === l.id ? 'Hide draft' : 'Draft replacement'}</Button>}
                </Inline>
              ))}
            </Stack>
          )}
          {s.insight.lines.length === 0 && <Text>Alerts and reviews on Jira tickets will show up here.</Text>}
        </SectionMessage>
      )}
      {draftText && (
        <Stack space="space.100">
          <Text>Select all and copy this into a new Confluence page, fill in the placeholders, and add the label "decision". Nothing has been written.</Text>
          <CodeBlock text={draftText} language="text" />
        </Stack>
      )}

      {s && <Health h={s.health} />}

      {s && !s.unchecked && (
        <Stack space="space.150">
          <Heading size="medium">Decisions under pressure</Heading>
          {pressureRows.length
            ? <DynamicTable head={pressureHead} rows={pressureRows} />
            : <Text>No decision has been challenged in the last 30 days. When a ticket conflicts with one, it appears here.</Text>}
          {pressureRows.length > 0 && <Muted>Review outcomes: each square is one alert. Red outdated, blue approved exception, green still valid, grey not reviewed.</Muted>}
        </Stack>
      )}

      {s?.unchecked && <Text>Could not check your Confluence permissions, so no decisions are listed. Try Refresh.</Text>}
      {s && !s.unchecked && (
        <Stack space="space.150">
          <Heading size="medium">All decisions</Heading>
          <Text>{`${allRows.length} · sorted by most challenged`}</Text>
          {s.hidden > 0 && <Text>{`${allRows.length} shown. Others are hidden by your Confluence permissions.`}</Text>}
          {allRows.length === 0
            ? <Text>No decision pages yet. Create a Confluence page with the label "decision" using the template in the README. Until then the panel uses sample decisions.</Text>
            : <DynamicTable head={allHead} rows={allRows} />}
        </Stack>
      )}
      <Muted>Read-only. You only see decisions you can open in Confluence.</Muted>
    </Stack>
  );
};
