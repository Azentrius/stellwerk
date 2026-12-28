// Where things stand on the display's first page.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const page = fs.readFileSync(path.join(import.meta.dirname, '..', 'ui', 'index.html'), 'utf8');

/** The column an element stands in: the last column opened before it. */
function columnOf(id: string): string {
  const at = page.indexOf(`id="${id}"`);
  assert.ok(at >= 0, `#${id} is on the page`);
  const columns = [...page.slice(0, at).matchAll(/class="col (col--[a-z]+)"/g)];
  return columns.at(-1)![1]!;
}

test("GitHub's line stands below the pull requests; the monitors, the hub's hints and the gauges in the status column", () => {
  assert.equal(columnOf('pulls'), 'col--waiting');
  assert.equal(columnOf('github-state'), 'col--waiting');
  for (const id of ['monitors', 'monitors-state', 'hub-state', 'hardware-state', 'rejected-state', 'raw-log-state', 'plans']) assert.equal(columnOf(id), 'col--status', id);
});

test('the middle column: the requests, the pull requests, the last decisions, the lines a tap opens, what GitHub has to say', () => {
  const ids = ['waiting-list', 'waiting-empty', 'queue', 'answers', 'pulls-section', 'decisions-list', 'pulls-toggle', 'decisions-toggle', 'github-state'];
  for (const id of ids) assert.equal(columnOf(id), 'col--waiting', id);
  inThisOrder(ids);
});

test('the status column: the clock, the tabs, then one area with hints, monitors, hardware and plans', () => {
  inThisOrder(['clock', 'page-tabs', 'hub-state', 'status-details', 'rejected-state', 'raw-log-state', 'monitors', 'gauge-sections', 'hardware', 'plans']);
  const area = page.slice(page.lastIndexOf('<div', page.indexOf('id="status-details"')), page.indexOf('class="az-signature"'));
  assert.equal((area.match(/<div/g) ?? []).length - (area.match(/<\/div>/g) ?? []).length, 0, 'the area closes before the signature');
});

test('the page has one main heading: the name in the signature', () => {
  assert.equal(page.split('<h1').length - 1, 1);
  assert.ok(page.includes('<h1 class="az-signature__meta"><span>Stellwerk {{version}}</span></h1>'));
});

function inThisOrder(ids: string[]): void {
  const at = ids.map((id) => page.indexOf(`id="${id}"`));
  assert.ok(at.every((place, i) => place >= 0 && (i === 0 || place > at[i - 1]!)), ids.join(', '));
}
