import React, { useState, useEffect } from "react";
import ForgeReconciler, { Em, SectionMessage, Strong, Text, Heading, Button, Stack, Inline, Lozenge, DynamicTable } from "@forge/react";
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
