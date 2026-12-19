// Index page body, shared by the Jira Apps-menu page (jira:globalPage) and the global:ui page.
// UI Kit layout primitives only, with xcss space tokens. Everything per decision is already filtered to what
// this viewer can open. Colour is never the only signal: every bar segment and lozenge also has text.
import React, { useState, useEffect } from 'react';
import { Text, Heading, Button, Stack, Inline, Box, Lozenge, DynamicTable, SectionMessage, Strong, Em, Link, CodeBlock, Tooltip, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import { readableTime } from '../../../../src/check/freshness.js';

const INSTALL_URL = 'https://developer.atlassian.com/console/install/c0ccb3de-0244-442d-9f42-59ae6452bc3f?signature=AYABeK6nwBBYiCp5Vr0fz4%2F0ZM8AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBmQZeqYOkuO%2FtKc8DFc8%2BVAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIKZOxZh8OVHsF0x7QIBEIA7lDGnWkwN6fjkpcQWKR3fkLaScEkacUXFUCGYVD3vKdSv3yyAzMUZmDdyVHSH%2FTTGbfKWYxY5QGLvZScAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHN4mTsr2XE65xSf5l0CNCVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh2ShN1rT2piTInA2AgEQgDuDE4C4j%2FA8XtLrNiIeAtXQLgr33r36LylYozsq1lY%2BwzsPZKJGNgf5fxJeERirDquAozivaCqXwDhEJQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAStEQ%2F815onCW%2BKmiMBChCAAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwUFg9b5fgrqtvuLUACARCAO1fDoI8LIwSMr4SnkTDOQjM%2FQj0a4i%2BTUXSAMvqqAlXAig7PWJw%2B5cRjyknc8lBbJ0KCCQ3%2BgjXNl88VAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKSP8FzfeY4BOg2wWTD2U17%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJiG0rV9ADQaTkjwdg5EYX1GOELDZNZcdIhRks4H%2BuF3XV1eA6%2Bvdxn5R8RjXpmWcGVnW%2FXt%2F0gAo%2FbfjLoN4nnBVA%3D&product=jira&product=confluence';

const tileBox = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.200', minWidth: 'size.1000' });
const warnBox = xcss({ borderColor: 'color.border.warning', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.200', minWidth: 'size.1000', backgroundColor: 'color.background.warning' });
const barBox = xcss({ width: '100%', minWidth: 'size.600', borderRadius: 'border.radius' });
const SEG = { outdated: 'color.background.accent.red.subtle', exception: 'color.background.accent.blue.subtle', followed: 'color.background.accent.green.subtle', notReviewed: 'color.background.accent.gray.subtler' };
const seg = (key, pct) => xcss({ width: `${pct}%`, height: 'size.100', backgroundColor: SEG[key] });

const Tip = ({ tip, children }) => <Tooltip content={tip}>{children}</Tooltip>;
const Right = ({ children }) => <Inline alignInline="end"><Text>{children}</Text></Inline>;

const Stat = ({ label, tip, value, context, warning }) => (
  <Box xcss={warning ? warnBox : tileBox}>
    <Stack space="space.050">
      <Tip tip={tip}><Text><Em>{label}</Em></Text></Tip>
      <Heading size="xlarge">{String(value)}</Heading>
      <Text>{context}</Text>
    </Stack>
  </Box>
);

// Compact stacked bar of review outcomes: outdated, exception, still valid, not reviewed, with a text line under it.
const Outcomes = ({ p }) => {
  const r = p.reviews;
  const total = r.outdated + r.exception + r.followed + r.notReviewed;
  return (
    <Stack space="space.050">
      {total > 0 && (
        <Box xcss={barBox}>
          <Inline space="space.0">
            {['outdated', 'exception', 'followed', 'notReviewed'].filter((k) => r[k] > 0).map((k) => <Box key={k} xcss={seg(k, Math.round((100 * r[k]) / total))} />)}
          </Inline>
        </Box>
      )}
      <Text>{p.outcomes}</Text>
    </Stack>
  );
};

const pressureHead = { cells: [
  { key: 'd', content: 'Decision' },
  { key: 'c', content: <Tip tip="New work proposes something a decision rejected."><Text>Conflicts (30 days)</Text></Tip> },
  { key: 'o', content: <Tip tip="What reviewers chose on those conflicts: outdated, approved exception, still valid, or not reviewed yet."><Text>Review outcomes</Text></Tip> },
  { key: 's', content: <Tip tip="Revisit = 2 or more reviewers say the decision is outdated. Watch = challenged but not yet judged outdated."><Text>Signal</Text></Tip> },
  { key: 'a', content: 'Action' },
] };

const allHead = { cells: [
  { key: 'd', content: 'Decision' }, { key: 's', content: 'Status' }, { key: 'o', content: 'Owner' },
  { key: 'c', content: <Tip tip="New work proposes something a decision rejected."><Text>Conflicts</Text></Tip> },
  { key: 'r', content: <Tip tip="New work reopens something already decided."><Text>Reminders</Text></Tip> },
  { key: 'l', content: 'Last changed' },
] };

const TryIt = () => (
  <Stack space="space.100">
    <Text>1. <Link href={INSTALL_URL} openNewTab>Install from this link</Link>. On a site with no decision pages yet, sample decisions load automatically.</Text>
    <Text>2. Create these tickets: "Switch STT to self-hosted Whisper" (conflict), "Log clickstream analytics events to MongoDB" (quiet, out of scope), "Switch voice replies to Amazon Polly" (conflict with the active decision, not the superseded one).</Text>
    <Text>3. Add your own: use the decision template and the label "decision".</Text>
    <Text>4. Coding agent: an admin turns on the tools under Connected apps, then add the MCP server (see README).</Text>
    <Text>5. The Rovo agent needs a Rovo-enabled site.</Text>
  </Stack>
);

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
  const showGuide = guide ?? !!s?.sample;
  const draftText = draft && (s?.pressure.find((p) => p.id === draft)?.draft || null);
  const syncText = s ? s.freshness.replace(/^Decisions last synced /, 'Synced ') : '';
  const syncAppearance = !s ? 'default' : s.freshness.startsWith('Indexing') ? 'moved' : /fail|error|could not/i.test(s.freshness) ? 'removed' : 'success';

  const pressureRows = (s?.pressure || []).map((p) => ({
    key: p.id,
    cells: [
      { content: p.url ? <Link href={p.url} openNewTab>{p.id} {p.title}</Link> : `${p.id} ${p.title}` },
      { content: <Right>{p.conflicts}</Right> },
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
      { content: <Right>{r.conflicts === null ? '' : String(r.conflicts)}</Right> },
      { content: <Right>{r.reminders === null ? '' : String(r.reminders)}</Right> },
      { content: when(r.indexedAt) },
    ],
  }));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="start" shouldWrap space="space.150">
        <Stack space="space.050">
          <Text>Your team's decisions, checked against new work.</Text>
          <Text><Em>Decision Guard reads decisions your team recorded in Confluence and flags new Jira work that goes against them.</Em></Text>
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
      {showGuide && <SectionMessage appearance="information" title="Try it in 2 minutes"><TryIt /></SectionMessage>}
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
          <Text>Copy this into a new Confluence page, fill in the placeholders, and add the label "decision". Nothing has been written.</Text>
          <CodeBlock text={draftText} language="text" />
        </Stack>
      )}

      {s && (
        <Inline space="space.200" shouldWrap>
          <Stat label="Decisions" tip="Decision pages indexed from Confluence." value={s.tiles.decisions.value} context={s.tiles.decisions.context} />
          <Stat label="Alerts, 30 days" tip="Conflicts: new work proposes something a decision rejected. Reminders: new work reopens something already decided." value={s.tiles.alerts.value} context={s.tiles.alerts.context} />
          <Stat label="Reviewed" tip="Share of alerts a person marked reviewed." value={s.tiles.reviewed.value} context={s.tiles.reviewed.context} />
          <Stat label="Need attention" tip="Decisions where 2 or more reviewers say it looks outdated." value={s.tiles.attention.value} context={s.tiles.attention.context} warning={s.tiles.attention.warning} />
        </Inline>
      )}

      {s && !s.unchecked && (
        <Stack space="space.150">
          <Heading size="medium">Decisions under pressure</Heading>
          {pressureRows.length
            ? <DynamicTable head={pressureHead} rows={pressureRows} />
            : <Text>No decision has been challenged in the last 30 days. When a ticket conflicts with one, it appears here.</Text>}
          {pressureRows.length > 0 && <Text><Em>Review outcomes: red outdated, blue approved exception, green still valid, grey not reviewed.</Em></Text>}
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
      <Text><Em>Read-only. You only see decisions you can open in Confluence.</Em></Text>
    </Stack>
  );
};
