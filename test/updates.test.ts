// The lines of the pull request list: Dependabot's behind one line, what needs somebody first.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PullRequestView } from '../src/shared/protocol.js';
import { DEPENDABOT, failing, pullLines } from '../ui/src/updates.ts';

const pull = (repo: string, number: number, updatedAt: number, extra: Partial<PullRequestView> = {}): PullRequestView => ({
  repo,
  number,
  title: `Change ${number}`,
  author: 'stefan-azentrius',
  draft: false,
  updatedAt,
  checks: 'passing',
  conflict: false,
  ...extra,
});
const bot = (repo: string, number: number, updatedAt: number, extra: Partial<PullRequestView> = {}) => pull(repo, number, updatedAt, { author: DEPENDABOT, ...extra });

/** The lines as short words: a pull request as repo#number, the updates line as repositories[pull requests]. */
const shape = (pulls: PullRequestView[]) =>
  pullLines(pulls).map((line) => ('pull' in line ? `${line.pull.repo}#${line.pull.number}` : `${line.updates.repos}[${line.updates.pulls.map((p) => `${p.repo}#${p.number}`).join(' ')}]`));

test("Dependabot's pull requests of all repositories stand behind one line, where the newest of them stands", () => {
  // Most recently updated first, as the hub sends them.
  const pulls = [pull('sanctum', 27, 10), bot('sanctum', 26, 9), bot('web', 25, 8), pull('sanctum', 23, 7), bot('sanctum', 24, 6), pull('lautwerk', 52, 4)];
  assert.deepEqual(shape(pulls), ['sanctum#27', '2[sanctum#26 web#25 sanctum#24]', 'sanctum#23', 'lautwerk#52']);
});

test('what needs somebody first: failed checks and conflicts, then ready, running, and drafts last', () => {
  const pulls = [
    pull('a', 1, 9, { draft: true, checks: 'failing' }),
    pull('a', 2, 8, { checks: 'pending' }),
    pull('a', 3, 7),
    pull('a', 4, 6, { conflict: true, checks: 'pending' }),
    pull('a', 5, 5, { checks: 'failing' }),
    pull('a', 6, 4, { checks: 'none' }),
    bot('b', 7, 3),
    bot('b', 8, 2, { checks: 'failing' }),
  ];
  assert.deepEqual(shape(pulls), ['a#4', 'a#5', '1[b#8 b#7]', 'a#3', 'a#6', 'a#2', 'a#1']);
  assert.equal(failing(pulls), 3);
});

test('one alone keeps its own line; other bots and people are never put together', () => {
  const pulls = [bot('web', 4, 5), pull('web', 3, 4, { author: 'renovate[bot]' }), pull('web', 2, 3, { author: 'renovate[bot]' }), pull('web', 1, 2)];
  assert.deepEqual(shape(pulls), ['web#4', 'web#3', 'web#2', 'web#1']);
  assert.deepEqual(shape([]), []);
});

test('the line has the worst checks, any conflict and the time of the newest', () => {
  const line = (pulls: PullRequestView[]) => {
    const [first] = pullLines(pulls);
    assert.ok(first && 'updates' in first);
    return first.updates;
  };
  const a = line([bot('api', 3, 30, { checks: 'passing' }), bot('api', 2, 20, { checks: 'failing' }), bot('api', 1, 10, { checks: 'pending' })]);
  assert.equal(a.checks, 'failing');
  assert.equal(a.conflict, false);
  assert.equal(a.updatedAt, 30);
  assert.equal(line([bot('api', 2, 20, { checks: 'none' }), bot('api', 1, 10, { checks: 'pending' })]).checks, 'pending');
  assert.equal(line([bot('api', 2, 20, { checks: 'none' }), bot('api', 1, 10, { checks: 'passing' })]).checks, 'passing');
  assert.equal(line([bot('api', 2, 20, { checks: 'none' }), bot('api', 1, 10, { checks: 'none' })]).checks, 'none');
  assert.equal(line([bot('api', 2, 20), bot('api', 1, 10, { conflict: true })]).conflict, true);
});
