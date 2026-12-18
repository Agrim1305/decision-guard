// Confluence page and label events, with the Forge calls injected so it is tested without Forge.
//
// Every event ends in exactly one logged line: either what happened to the page, or why it was
// skipped. Nothing is dropped silently.
//
// deps: indexPage(pageId, eventVersion, { relabel }) -> outcome string, recordSync(ok, error?), log(line)
const VERSIONED = /:(created|updated):page$/; // only these carry a trustworthy version in the payload
const LABEL = /:(added|removed):label$/;

export async function handleContentEvent(event, { indexPage, recordSync, log }) {
  const type = event?.eventType || 'unknown';
  const content = event?.content;
  if (!content) return log(`indexer skipped ${type}: no content in the payload (a label on a space or template, or an unexpected shape)`);
  if (!content.id) return log(`indexer skipped ${type}: content has no id`);
  if (content.type !== 'page') return log(`indexer skipped ${type}: content ${content.id} is a ${content.type}, not a page`);
  // Label events: the page's labels are re-read, so "added" indexes it if it now carries the decision
  // label and "removed" drops it if it no longer does. Both are the same re-read-and-decide path.
  const version = VERSIONED.test(type) ? content.version?.number : undefined;
  // A label change does not bump the page version, so the "same version, nothing to do" shortcut must not apply.
  const outcome = await indexPage(content.id, version, { relabel: LABEL.test(type) });
  const why = LABEL.test(type) ? ` (label ${event.label?.name ?? '?'})` : '';
  log(`indexer ${type} page ${content.id} v${version ?? '?'}${why} -> ${outcome}`);
  if (outcome === 'failed') await recordSync(false, `page ${content.id} could not be indexed`);
  else if (outcome !== 'skipped') await recordSync(true);
}
