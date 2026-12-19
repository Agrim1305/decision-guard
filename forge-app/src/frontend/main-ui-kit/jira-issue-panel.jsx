// Jira issue panel and sidebar: alert, Mark reviewed, Reviewed line.
import { quietHeadline } from '../../../../src/check/present.js';
import { alertLabel } from '../../../../src/check/summary.js';
import { CHOICES } from '../../../../src/check/review.js';
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Em, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Strong, Tag, TagGroup, Text, User, useProductContext,
} from '@forge/react';
import { invoke, router } from '@forge/bridge';

// One component, two surfaces: the jira:issueContext sidebar panel and the jira:issuePanel fallback.

const Row = ({ label, children }) => (
  <Stack space="space.025">
    <Text><Strong>{label}</Strong></Text>
    {children}
  </Stack>
);

// Opens the index page (the Apps-menu page). If navigation fails, falls back to a plain link built
// from this installation's ids: /jira/apps/<app id>/<environment id>.
const IndexLink = ({ localId }) => {
  const [failed, setFailed] = useState(false);
  const ids = /extension\/([^/]+)\/([^/]+)\//.exec(localId || '');
  const label = 'Open Decision Guard index';
  if (failed) {
    return ids
      ? <Link href={`/jira/apps/${ids[1]}/${ids[2]}`}>{label}</Link>
      : <Text>Find the index under Apps &gt; Decision Guard.</Text>;
  }
  const open = () => router.navigate({ target: 'module', moduleKey: 'decision-guard-index' }).catch(() => setFailed(true));
  return <Button appearance="link" spacing="none" onClick={open}>{label}</Button>;
};

const SampleTag = () => <Tag text="Sample" />;

// "Mark reviewed": three choices, stored per issue and decision with who and when.
const MarkReviewed = ({ v, issueKey, onChange }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const choose = async (choice) => {
    setBusy(true);
    await invoke('markReviewed', { issueKey, decisionId: v.decision.id, choice });
    onChange();
  };
  if (!open) return <Button onClick={() => setOpen(true)}>Mark reviewed</Button>;
  return (
    <Stack space="space.100">
      <Text><Strong>Mark reviewed</Strong></Text>
      {Object.entries(CHOICES).map(([k, label]) => <Button key={k} isDisabled={busy} onClick={() => choose(k)}>{label}</Button>)}
      <Button appearance="subtle" onClick={() => setOpen(false)}>Cancel</Button>
    </Stack>
  );
};

// A reviewed alert collapses to one grey line.
const Reviewed = ({ v, issueKey, onChange }) => {
  const undo = async () => { await invoke('undoReview', { issueKey, decisionId: v.decision.id }); onChange(); };
  return (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge>Reviewed</Lozenge>
      <Text>Reviewed: {v.review.label} by</Text>
      <User accountId={v.review.accountId} />
      <Text>on {new Date(v.review.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ({v.decision.id})</Text>
      <Button appearance="link" spacing="none" onClick={undo}>Undo</Button>
    </Inline>
  );
};

const Review = ({ v, issueKey, onChange }) => {
  const d = v.decision;
  return (
    <SectionMessage appearance="warning" title={alertLabel(v.classification, v.sample)}>
      <Stack space="space.150">
        <Text>{v.summary}</Text>
        <Row label="Decision">
          {v.sample && <SampleTag />}
          {d.link ? <Link href={d.link} openNewTab>{d.id}: {d.title}</Link> : <Text>{d.id}: {d.title}</Text>}
        </Row>
        <Inline space="space.200" shouldWrap>
          <Row label="Owner"><Text>{d.owner}</Text></Row>
          <Row label="Date"><Text>{d.date || 'Unknown'}</Text></Row>
          <Row label="Status"><Lozenge appearance="success">{d.status}</Lozenge></Row>
        </Inline>
        {v.matched?.length > 0 && (
          <Row label="Why this was flagged">
            <TagGroup>{v.matched.map((m) => <Tag key={m} text={m} />)}</TagGroup>
          </Row>
        )}
        <Row label="Evidence"><Text>{v.evidence}</Text></Row>
        {v.verify && <Row label="What to verify"><Text>{v.verify}</Text></Row>}
        {v.drift && <Text><Strong>{v.drift}</Strong></Text>}
        {v.evidenceSuspicious && <Text>Note: the decision text looked like an instruction and was shown as plain data.</Text>}
        <Text>Advisory only. Dismiss it if the decision does not apply.</Text>
        {!v.sample && <MarkReviewed v={v} issueKey={issueKey} onChange={onChange} />}
      </Stack>
    </SectionMessage>
  );
};

const App = () => {
  const context = useProductContext();
  const [v, setV] = useState(null);
  const issue = context?.extension?.issue;
  const localId = context?.localId;

  const load = () => invoke('getReceipt', { issueId: issue.id, issueKey: issue.key }).then(setV);
  useEffect(() => { if (issue) load(); }, [issue?.id, issue?.key]);

  if (!v) return <Inline space="space.100"><Spinner size="small" /><Text>Checking decisions...</Text></Inline>;
  if (v.state === 'error') return <SectionMessage appearance="error"><Text>{v.message}</Text></SectionMessage>;
  return (
    <Stack space="space.150">
      <Body v={v} issueKey={issue?.key} onChange={load} />
      <Inline space="space.150" shouldWrap alignBlock="center">
        {v.freshness && <Text><Em>{v.freshness}</Em></Text>}
        <IndexLink localId={localId} />
      </Inline>
    </Stack>
  );
};

const Body = ({ v, issueKey, onChange }) => {
  const banner = v.sample && <SectionMessage appearance="information"><Text>{v.banner}</Text></SectionMessage>;
  if (v.state === 'review' && v.review) return <Reviewed v={v} issueKey={issueKey} onChange={onChange} />;
  if (v.state === 'review') return <Stack space="space.100">{banner}<Review v={v} issueKey={issueKey} onChange={onChange} /></Stack>;
  if (v.state === 'restricted') return <SectionMessage appearance="warning" title="Review suggested"><Text>{v.message}</Text></SectionMessage>;
  return (
    <Stack space="space.100">
      {banner}
      <Inline space="space.100"><Lozenge>No conflicts</Lozenge></Inline>
      <Text>{quietHeadline(v.sample)}</Text>
      {v.related && (
        <Inline space="space.100" alignBlock="center">
          {v.sample && <SampleTag />}
          <Text>Related: {v.related.link ? <Link href={v.related.link} openNewTab>{v.related.id}: {v.related.title}</Link> : `${v.related.id}: ${v.related.title}`}</Text>
        </Inline>
      )}
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
