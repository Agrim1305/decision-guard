import React, { useState, useEffect } from "react";
import ForgeReconciler, { Em, Link, SectionMessage, Strong, Text, Heading, Button, Stack, Inline, Lozenge, DynamicTable } from "@forge/react";
import { Global, Sidebar, LinkMenuItem, Main } from "@forge/react/global";
import { invoke } from '@forge/bridge';

// Index status: one row per decision page, with ok / malformed / failed and the reason.
const COLOR = { ok: 'success', malformed: 'moved', failed: 'removed' };
const head = { cells: ['Page', 'Version', 'Status', 'Detail', 'Indexed at'].map((c) => ({ key: c, content: c })) };

const App = () => {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => invoke('indexStatus').then(setS);
  useEffect(() => { load(); }, []);

  const reindex = async () => {
    setBusy(true);
    await invoke('reindex');
    setTimeout(() => { load(); setBusy(false); }, 8000); // the rebuild runs in the background queue
  };

  const rows = (s?.pages || []).map((p) => ({
    key: p.pageId,
    cells: [
      { content: p.title }, { content: String(p.version) },
      { content: <Lozenge appearance={COLOR[p.status]}>{p.status}</Lozenge> },
      { content: p.error || '' }, { content: p.indexedAt },
    ],
  }));

  return (
    <Global>
      <Sidebar><LinkMenuItem label="Index" href="home" /></Sidebar>
      <Main>
        <Stack space="space.200">
          <Heading size="large">Decision Guard index</Heading>
          {s?.sample && <SectionMessage appearance="information"><Text>{s.banner}</Text></SectionMessage>}
          {s ? (
            <Text>
              {s.indexed} indexed, {s.malformed} malformed, {s.failed} failed. Last indexed: {s.lastIndexedAt || 'never'}.
              {s.rebuild?.finishedAt ? ` Last full rebuild: ${s.rebuild.finishedAt}.` : ' Full rebuild has not finished yet.'}
            </Text>
          ) : <Text>Loading...</Text>}
          {s && <Text><Strong>{s.freshness}</Strong></Text>}
          <SectionMessage title="Try it in 2 minutes">
            <Stack space="space.050">
              <Text>1. <Link href="https://developer.atlassian.com/console/install/c0ccb3de-0244-442d-9f42-59ae6452bc3f?signature=AYABeK6nwBBYiCp5Vr0fz4%2F0ZM8AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBmQZeqYOkuO%2FtKc8DFc8%2BVAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDIKZOxZh8OVHsF0x7QIBEIA7lDGnWkwN6fjkpcQWKR3fkLaScEkacUXFUCGYVD3vKdSv3yyAzMUZmDdyVHSH%2FTTGbfKWYxY5QGLvZScAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHN4mTsr2XE65xSf5l0CNCVAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMh2ShN1rT2piTInA2AgEQgDuDE4C4j%2FA8XtLrNiIeAtXQLgr33r36LylYozsq1lY%2BwzsPZKJGNgf5fxJeERirDquAozivaCqXwDhEJQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAStEQ%2F815onCW%2BKmiMBChCAAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwUFg9b5fgrqtvuLUACARCAO1fDoI8LIwSMr4SnkTDOQjM%2FQj0a4i%2BTUXSAMvqqAlXAig7PWJw%2B5cRjyknc8lBbJ0KCCQ3%2BgjXNl88VAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKSP8FzfeY4BOg2wWTD2U17%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJiG0rV9ADQaTkjwdg5EYX1GOELDZNZcdIhRks4H%2BuF3XV1eA6%2Bvdxn5R8RjXpmWcGVnW%2FXt%2F0gAo%2FbfjLoN4nnBVA%3D&product=jira&product=confluence" openNewTab>Install from this link</Link>. Sample decisions load automatically.</Text>
              <Text>2. Create these tickets: "Switch STT to self-hosted Whisper" (alert), "Log clickstream analytics events to MongoDB" (quiet, out of scope), "Switch voice replies to Amazon Polly" (alert from the active decision, not the superseded one).</Text>
              <Text>3. Add your own: use the decision template and the label "decision".</Text>
              <Text>4. Coding agent: an admin turns on the tools under Connected apps, then add the MCP server (see README).</Text>
              <Text>5. The Rovo agent needs Rovo enabled on the site.</Text>
            </Stack>
          </SectionMessage>
          <Inline space="space.100">
            <Button onClick={reindex} isDisabled={busy}>{busy ? 'Re-indexing...' : 'Re-index'}</Button>
            <Button onClick={load}>Refresh</Button>
          </Inline>
          <DynamicTable head={head} rows={rows} />
        </Stack>
      </Main>
    </Global>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
