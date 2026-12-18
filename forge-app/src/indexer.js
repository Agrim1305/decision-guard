// Entry points for the indexer modules declared in manifest.yml.
import { indexPage, rebuildStep, recordSync } from './lib/index-store.js';

// Confluence page/label trigger. Created, updated, restored, trashed, deleted and label add/remove
// all take the same path: re-read the page and let buildRecord decide (store, flag or remove).
export async function onPageEvent(event) {
  const id = event?.content?.id;
  if (!id || event.content.type !== 'page') return;
  // Only created/updated events carry a trustworthy version in the payload; others always re-fetch.
  const v = /:(created|updated):page$/.test(event.eventType) ? event.content.version?.number : undefined;
  const outcome = await indexPage(id, v);
  console.log(`indexer ${event.eventType} page ${id} v${v ?? '?'} -> ${outcome}`);
  if (outcome === 'failed') await recordSync(false, `page ${id} could not be indexed`);
  else if (outcome !== 'skipped') await recordSync(true);
}

// Queue consumer (manual Re-index, first run, and each continuation) and the hourly scheduled reconcile.
// All three take the same path: one bounded batch, which queues the next batch itself if it is not done.
export async function onRebuild(event) {
  const { status, results, error } = await rebuildStep(event?.body);
  console.log(`rebuild ${status}${results ? ` ${JSON.stringify(results)}` : ''}${error ? ` ${error}` : ''}`);
}
