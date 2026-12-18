import Resolver from '@forge/resolver';
import { indexStatus, requestReindex, ensureIndexed } from '../lib/index-store.js';

const resolver = new Resolver();

// Index status table; first load also queues the initial rebuild if none has ever run.
resolver.define('indexStatus', async () => { await ensureIndexed(); return indexStatus(); });
resolver.define('reindex', async () => { await requestReindex(); return { queued: true }; });

export const handler = resolver.getDefinitions();
