import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Em, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Strong, Tag, TagGroup, Text, useProductContext,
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

const Review = ({ v }) => {
  const d = v.decision;
  return (
    <SectionMessage appearance="warning" title="Review suggested">
      <Stack space="space.150">
        <Text>
          {v.classification === 'ALREADY_DECIDED'
            ? 'This work may re-open a decision your team already made.'
            : 'This work may conflict with a recorded team decision.'}
        </Text>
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
          <Row label="Matched terms">
            <TagGroup>{v.matched.map((m) => <Tag key={m} text={m} />)}</TagGroup>
          </Row>
        )}
        <Row label="Evidence"><Text>{v.evidence}</Text></Row>
        {v.verify && <Row label="What to verify"><Text>{v.verify}</Text></Row>}
        {v.drift && <Text><Strong>{v.drift}</Strong></Text>}
        {v.evidenceSuspicious && <Text>Note: the decision text looked like an instruction and was shown as plain data.</Text>}
        <Text>Advisory only. Dismiss it if the decision does not apply.</Text>
      </Stack>
    </SectionMessage>
  );
};

const App = () => {
  const context = useProductContext();
  const [v, setV] = useState(null);
  const issue = context?.extension?.issue;
  const localId = context?.localId;

  useEffect(() => {
    if (!issue) return;
    invoke('getReceipt', { issueId: issue.id, issueKey: issue.key }).then(setV);
  }, [issue?.id, issue?.key]);

  if (!v) return <Inline space="space.100"><Spinner size="small" /><Text>Checking decisions...</Text></Inline>;
  if (v.state === 'error') return <SectionMessage appearance="error"><Text>{v.message}</Text></SectionMessage>;
  return (
    <Stack space="space.150">
      <Body v={v} />
      <Inline space="space.150" shouldWrap alignBlock="center">
        {v.freshness && <Text><Em>{v.freshness}</Em></Text>}
        <IndexLink localId={localId} />
      </Inline>
    </Stack>
  );
};

const Body = ({ v }) => {
  const banner = v.sample && <SectionMessage appearance="information"><Text>{v.banner}</Text></SectionMessage>;
  if (v.state === 'review') return <Stack space="space.100">{banner}<Review v={v} /></Stack>;
  if (v.state === 'restricted') return <SectionMessage appearance="warning" title="Review suggested"><Text>{v.message}</Text></SectionMessage>;
  return (
    <Stack space="space.100">
      {banner}
      <Inline space="space.100"><Lozenge>No conflicts</Lozenge></Inline>
      <Text>No conflicts with recorded decisions.</Text>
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
