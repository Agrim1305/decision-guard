// Entry points for the indexer modules declared in manifest.yml.
import { indexPage, rebuildStep, recordSync } from './lib/index-store.js';
import { handleContentEvent } from '../../src/indexer/events.js';

// Confluence page and label trigger. Created, updated, restored, label added and label removed all take
// the same path: re-read the page and let buildRecord decide (store, flag or remove). See src/indexer/events.js.
export const onPageEvent = (event) => handleContentEvent(event, { indexPage: (id, v, opts) => indexPage(id, v, undefined, undefined, opts), recordSync, log: console.log });

// Queue consumer (manual Re-index, first run, and each continuation) and the hourly scheduled reconcile.
// All three take the same path: one bounded batch, which queues the next batch itself if it is not done.
export async function onRebuild(event) {
  const { status, results, error } = await rebuildStep(event?.body);
  console.log(`rebuild ${status}${results ? ` ${JSON.stringify(results)}` : ''}${error ? ` ${error}` : ''}`);
}
