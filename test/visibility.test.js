import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visiblePages, isAdminResponse } from '../src/indexer/visibility.js';
import { readableTime } from '../src/check/freshness.js';

const pages = [
  { pageId: '1', title: 'DEC-1: Transcription vendor' },
  { pageId: '2', title: 'DEC-2: SECRET restricted decision' },
  { pageId: '3', title: 'DEC-3: Database' },
];

test('a page the viewer cannot see is excluded from the table, with only a count of hidden rows', () => {
  const r = visiblePages(pages, new Set(['1', '3']));
  assert.deepEqual(r.pages.map((p) => p.pageId), ['1', '3']);
  assert.equal(r.hidden, 1);
  assert.equal(r.unchecked, false);
  assert.equal(JSON.stringify(r).includes('SECRET'), false);
});

test('a viewer who can see everything sees everything, nothing hidden', () => {
  const r = visiblePages(pages, new Set(['1', '2', '3']));
  assert.equal(r.pages.length, 3);
  assert.equal(r.hidden, 0);
});

test('if the permission search fails, no rows are shown (fails closed)', () => {
  const r = visiblePages(pages, null);
  assert.deepEqual(r.pages, []);
  assert.equal(r.hidden, 3);
  assert.equal(r.unchecked, true);
});

test('ids from the search are compared as strings; an empty index has nothing to hide or check', () => {
  assert.equal(visiblePages([{ pageId: 7 }], new Set(['7'])).pages.length, 1);
  assert.deepEqual(visiblePages([], null), { pages: [], hidden: 0, unchecked: false });
});

test('admin only when Jira says the user has ADMINISTER; anything else is not admin', () => {
  assert.equal(isAdminResponse({ permissions: { ADMINISTER: { havePermission: true } } }), true);
  assert.equal(isAdminResponse({ permissions: { ADMINISTER: { havePermission: false } } }), false);
  assert.equal(isAdminResponse({}), false);
  assert.equal(isAdminResponse(null), false);
});

test('readableTime: relative plus local time, "never" when empty', () => {
  const now = Date.parse('2026-12-18T05:00:00Z');
  assert.equal(readableTime('2026-12-18T04:35:00.000Z', now, 'en-GB', 'UTC'), '25 min ago (18 Dec 2026, 04:35)');
  assert.equal(readableTime(null, now), 'never');
  assert.equal(readableTime('garbage', now), 'never');
});
