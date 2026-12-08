/* oxlint-disable typescript/no-floating-promises -- node:test callbacks are sync */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { paintBannerCopy, paintFailMessage } from './map-paint-copy.ts';

const REV = 'a'.repeat(64);
const NEXT = 'b'.repeat(64);

test('first paint names the current revision', () => {
  const copy = paintBannerCopy({
    needs_paint: true,
    versions_behind: 1,
    map_revision: REV,
    map_revision_at: '2026-11-10T00:00:00Z',
  });
  assert.match(copy.lead, /no fue pintado/);
  assert.match(copy.compare, new RegExp(REV));
  assert.equal(copy.action, 'Pintar por primera vez');
});

test('a later revision asks to repaint', () => {
  const copy = paintBannerCopy({
    needs_paint: true,
    versions_behind: 2,
    map_revision: NEXT,
    painted_revision: REV,
    painted_at: '2026-11-10T00:10:00Z',
  });
  assert.match(copy.lead, /repintar/);
  assert.match(copy.compare, new RegExp(NEXT));
  assert.equal(copy.action, 'Pintar');
});

test('stale paint tells the user to paint the current revision', () => {
  assert.match(paintFailMessage('PAINT_STALE'), /ya no es la actual/);
});
