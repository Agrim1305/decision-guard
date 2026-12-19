// Index page resolver: status, re-index (admins only).
import Resolver from '@forge/resolver';
import { indexView, requestReindex, ensureIndexed, isSiteAdmin } from '../lib/index-store.js';

const resolver = new Resolver();

// Index status for the viewer (rows filtered by their Confluence permissions); first load also
// queues the initial rebuild if none has ever completed.
resolver.define('indexStatus', async () => { await ensureIndexed(); return indexView(); });

// Admin-only, enforced here and not just by hiding the button.
resolver.define('reindex', async () => {
  if (!(await isSiteAdmin())) return { queued: false, message: 'Only Jira site admins can re-index.' };
  await requestReindex();
  return { queued: true };
});

export const handler = resolver.getDefinitions();
