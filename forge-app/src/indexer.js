// Entry points for the indexer modules declared in manifest.yml.
import { indexPage, rebuildAll, recordSync } from './lib/index-store.js';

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

// Queue consumer (manual Re-index and first run) and hourly scheduled reconcile.
export async function onRebuild() {
  console.log(`rebuild ${JSON.stringify(await rebuildAll())}`);
}
