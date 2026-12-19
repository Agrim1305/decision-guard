// Index page body, shared by the Jira Apps-menu page (jira:globalPage) and the global:ui page.
// UI Kit components only. Everything per decision is already filtered to what this viewer can open.
import React, { useState, useEffect } from 'react';
import { Text, Heading, Button, Stack, Inline, Box, Lozenge, DynamicTable, SectionMessage, Strong, Link, CodeBlock, BarChart, Tooltip, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import { readableTime } from '../../../../src/check/freshness.js';

const INSTALL_URL = 'https://developer.atlassian.com/console/install/c0ccb3de-0244-442d-9f42-59ae6452bc3f?signature=AYABeK6nwBBYiCp5Vr0fz4%2F0ZM8AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBmQZeqYOkuO%2FtKc8DFc8%2BVAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIKZOxZh8OVHsF0x7QIBEIA7lDGnWkwN6fjkpcQWKR3fkLaScEkacUXFUCGYVD3vKdSv3yyAzMUZmDdyVHSH%2FTTGbfKWYxY5QGLvZScAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHN4mTsr2XE65xSf5l0CNCVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh2ShN1rT2piTInA2AgEQgDuDE4C4j%2FA8XtLrNiIeAtXQLgr33r36LylYozsq1lY%2BwzsPZKJGNgf5fxJeERirDquAozivaCqXwDhEJQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAStEQ%2F815onCW%2BKmiMBChCAAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwUFg9b5fgrqtvuLUACARCAO1fDoI8LIwSMr4SnkTDOQjM%2FQj0a4i%2BTUXSAMvqqAlXAig7PWJw%2B5cRjyknc8lBbJ0KCCQ3%2BgjXNl88VAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKSP8FzfeY4BOg2wWTD2U17%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJiG0rV9ADQaTkjwdg5EYX1GOELDZNZcdIhRks4H%2BuF3XV1eA6%2Bvdxn5R8RjXpmWcGVnW%2FXt%2F0gAo%2FbfjLoN4nnBVA%3D&product=jira&product=confluence';

const tileBox = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.200', minWidth: '150px' });
const cardBox = xcss({ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius', padding: 'space.200' });

const Stat = ({ label, value }) => (
  <Box xcss={tileBox}>
    <Stack space="space.050">
      <Heading size="xlarge">{String(value)}</Heading>
      <Text>{label}</Text>
    </Stack>
  </Box>
);

// One decision under pressure: the sentence, a lozenge when it is worth revisiting, and the draft button.
const RevisitCard = ({ item }) => {
  const [show, setShow] = useState(false);
  return (
    <Box xcss={cardBox}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>{item.sentence}</Text>
          {item.highlight && <Lozenge appearance="moved" isBold>Worth revisiting</Lozenge>}
        </Inline>
        {item.draft && <Inline><Button onClick={() => setShow(!show)}>{show ? 'Hide draft' : 'Draft a replacement decision'}</Button></Inline>}
        {show && (
          <Stack space="space.050">
            <Text>Copy this into a new Confluence page, fill in the placeholders, and add the label "decision". Nothing has been written.</Text>
            <CodeBlock text={item.draft} language="text" />
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

const rowStatus = (r) => {
  if (r.status === 'malformed' || r.status === 'failed') {
    return <Tooltip content={r.error || r.status}><Lozenge appearance="removed">{r.status === 'failed' ? 'Failed' : 'Needs fixing'}</Lozenge></Tooltip>;
  }
  return <Lozenge appearance={r.decisionStatus === 'ACTIVE' ? 'success' : 'default'}>{r.decisionStatus || 'Unknown'}</Lozenge>;
};

const head = { cells: ['Decision', 'Status', 'Owner', 'Alerts (30 days)', 'Last changed'].map((c) => ({ key: c, content: c })) };

const TryIt = () => (
  <Stack space="space.100">
    <Text>1. <Link href={INSTALL_URL} openNewTab>Install from this link</Link>. On a site with no decision pages yet, sample decisions load automatically.</Text>
    <Text>2. Create these tickets: "Switch STT to self-hosted Whisper" (alert), "Log clickstream analytics events to MongoDB" (quiet, out of scope), "Switch voice replies to Amazon Polly" (alert from the active decision, not the superseded one).</Text>
    <Text>3. Add your own: use the decision template and the label "decision".</Text>
    <Text>4. Coding agent: an admin turns on the tools under Connected apps, then add the MCP server (see README).</Text>
    <Text>5. The Rovo agent needs a Rovo-enabled site.</Text>
  </Stack>
);

export const IndexBody = () => {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [tryIt, setTryIt] = useState(null); // null: follow sample mode; true/false: the user chose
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

  const rows = (s?.rows || []).map((r) => ({
    key: r.pageId,
    cells: [
      { content: r.url ? <Link href={r.url} openNewTab>{r.title}</Link> : r.title },
      { content: rowStatus(r) },
      { content: r.owner || '' },
      { content: r.alerts === null ? '' : String(r.alerts) },
      { content: readableTime(r.indexedAt) },
    ],
  }));
  const problems = s ? s.malformed + s.failed : 0;
  const open = tryIt ?? !!s?.sample;

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="start" shouldWrap>
        <Stack space="space.050">
          <Heading size="large">Decision Guard</Heading>
          <Text>Your team's decisions, checked against new work.</Text>
        </Stack>
        <Inline space="space.100" alignBlock="center">
          <Tooltip content={s && !s.isAdmin ? 'Only Jira site admins can re-index.' : 'Read every decision page again.'}>
            <Button spacing="compact" onClick={reindex} isDisabled={busy || !s?.isAdmin}>{busy ? 'Re-indexing...' : 'Re-index'}</Button>
          </Tooltip>
          <Button spacing="compact" onClick={load}>Refresh</Button>
        </Inline>
      </Inline>
      {note && <Text>{note}</Text>}
      {s?.sample && <SectionMessage appearance="information"><Text>{s.banner}</Text></SectionMessage>}
      {!s && <Text>Loading...</Text>}
      {s && (
        <Stack space="space.100">
          <Inline space="space.200" shouldWrap>
            <Stat label="Decisions" value={s.tiles.decisions} />
            <Stat label="Alerts this month" value={s.tiles.alerts} />
            <Stat label="Reviewed" value={s.tiles.reviewed} />
            <Stat label="Need revisiting" value={s.tiles.needRevisiting} />
          </Inline>
          <Tooltip content={`Last indexed ${readableTime(s.lastIndexedAt)}. ${s.rebuild?.finishedAt ? `Last full rebuild ${readableTime(s.rebuild.finishedAt)}.` : 'The first full rebuild has not finished yet.'}`}>
            <Text>{s.freshness} · {problems ? `${problems} page${problems === 1 ? '' : 's'} need fixing` : 'no problems found'}</Text>
          </Tooltip>
        </Stack>
      )}
      {s && !s.unchecked && (
        <Stack space="space.100">
          <Heading size="medium">Decisions to revisit</Heading>
          {s.revisit.length
            ? s.revisit.map((i) => <RevisitCard key={i.id} item={i} />)
            : <Text>No decisions are under pressure right now. Alerts and reviews on tickets will show up here.</Text>}
        </Stack>
      )}
      {s && !s.unchecked && s.chart.length > 0 && (
        <Stack space="space.100">
          <Heading size="medium">Alerts per decision, last 30 days</Heading>
          <BarChart data={s.chart} xAccessor="decision" yAccessor="alerts" height={240} hideMenu />
        </Stack>
      )}
      {s?.unchecked && <Text>Could not check your Confluence permissions, so no decisions are listed. Try Refresh.</Text>}
      {s && !s.unchecked && (
        <Stack space="space.100">
          <Heading size="medium">All decisions</Heading>
          {s.hidden > 0 && <Text>{rows.length} shown. Others are hidden by your Confluence permissions.</Text>}
          {s.sample && rows.length === 0
            ? <Text>No decision pages yet. Create a Confluence page with the label "decision" using the template in the README. Until then the panel uses sample decisions.</Text>
            : <DynamicTable head={head} rows={rows} emptyView="No decisions to show. Add a Confluence page with the label decision." />}
        </Stack>
      )}
      <Stack space="space.100">
        <Inline><Button appearance="subtle" onClick={() => setTryIt(!open)}>{open ? 'Hide: try it in 2 minutes' : 'Show: try it in 2 minutes'}</Button></Inline>
        {open && <SectionMessage title="Try it in 2 minutes"><TryIt /></SectionMessage>}
      </Stack>
    </Stack>
  );
};
