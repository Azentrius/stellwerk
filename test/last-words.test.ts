// The end of an agent's last answer as the display shows it: plain, short, and nothing but words.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_LAST_WORDS, lastWords } from '../src/hub/last-words.ts';

test('the last two sentences of the last paragraph', () => {
  assert.equal(lastWords('I looked at it.\n\nThe tests pass. The door in level 5 stays shut. I noted that.'), 'The door in level 5 stays shut. I noted that.');
  assert.equal(lastWords('Done.'), 'Done.');
  assert.equal(lastWords('Version 0.14.0 is ready. See e.g. the notes.'), 'Version 0.14.0 is ready. See e.g. the notes.', 'a dot inside a number or an abbreviation ends no sentence');
});

test('Markdown goes, its words stay', () => {
  assert.equal(lastWords('## Result\n\n- All **eight** levels `run`, see [the notes](https://example.com/n).'), 'All eight levels run, see the notes.');
  assert.equal(lastWords('Use this:\n\n```sh\nnpm test\n```'), 'Use this:');
  assert.equal(lastWords('Use this:\n\n```sh\nnpm test'), 'Use this:', 'also when the block is not closed');
  assert.equal(lastWords('All good.\n\n| a | b |\n|---|---|\n| 1 | 2 |'), 'All good.');
  assert.equal(lastWords('All good.\n\n---\n'), 'All good.');
  assert.equal(lastWords('2 * 3 * 4 is 24, and snake_case_names stay.'), '2 * 3 * 4 is 24, and snake_case_names stay.');
});

test('a heading and each item of a list stand for themselves', () => {
  assert.equal(lastWords('## Result\nIt works.'), 'It works.');
  assert.equal(lastWords('Open:\n- the door in level 5\n- the sound\n2. the light'), 'the light');
  assert.equal(lastWords('> quoted words\n> go on'), 'quoted words go on');
});

test('at most so many characters, never half of one', () => {
  const long = lastWords(`${'😀'.repeat(400)} end`)!;
  assert.equal([...long].length, MAX_LAST_WORDS);
  assert.ok(long.endsWith('…') && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(long));
  const two = lastWords(`${'a'.repeat(200)}. ${'B'.repeat(200)}.`)!;
  assert.equal(two, `${'B'.repeat(200)}.`, 'two sentences only when both fit');
});

test('nothing in words is nothing', () => {
  for (const message of [undefined, '', '  \n ', '---', '```\ncode\n```', '👍']) assert.equal(lastWords(message), null);
});

test('a long answer full of marks takes no time', () => {
  const started = performance.now();
  for (const piece of ['*', '`', '[', '[a](', '_', '**a', '**a ', '```\n', '| ', '- ', '. A', '. (', '\n \n ']) lastWords(piece.repeat(200_000));
  assert.ok(performance.now() - started < 1000);
});
