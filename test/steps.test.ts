// The list of steps of the Claude desktop app: its calls in the shapes seen, and what is no list.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_STEP, MAX_STEPS, stepsAfter, type Steps } from '../src/hub/steps.ts';

const item = (content: unknown, status: unknown = 'pending') => ({ content, status });
const items = [item('Read the plan', 'completed'), item('Build it', 'in_progress'), item('Test it'), item('Write it down')];
/** The step after these calls, by its number; null when none is in progress, undefined when no list is known. */
const at = (...calls: Array<Record<string, unknown> | undefined>) => {
  const steps = calls.reduce<Steps | null>((list, call) => stepsAfter(list, call), null);
  return steps === null ? undefined : steps.current === null ? null : steps.current + 1;
};

test('a new list says which step is in progress', () => {
  const steps = stepsAfter(null, { scope: 'first_task', intro: 'x', items })!;
  assert.deepEqual([steps.items.length, steps.current, steps.items[1]!.text], [4, 1, 'Build it']);
  assert.equal(at({ items: [item('a'), item('b')] }), null, 'none yet');
  assert.equal(at({ items: [item('a', 'in_progress'), item('b', 'in_progress')] }), 1, 'the first of two');
});

test('advance goes on to the next step, and after the last to none', () => {
  const on = { advance: true };
  assert.equal(at({ items }, on), 3);
  assert.equal(at({ items }, on, on), 4);
  assert.equal(at({ items }, on, on, on), null);
  assert.equal(at({ items }, on, on, on, on), null);
  assert.equal(at({ items: [item('a'), item('b')] }, on), 1, 'to the first when none was in progress');
  assert.equal(at({ items: [item('a', 'in_progress'), item('b', 'completed'), item('c')] }, on), 3, 'past one that is done');
});

test('done and start name steps by their number', () => {
  assert.equal(at({ items }, { done: [2, 3], start: 4 }), 4);
  assert.equal(at({ items }, { start: 3 }), 3);
  assert.equal(at({ items }, { done: [2] }), null, 'the one in progress is done, no other started');
  assert.equal(at({ items }, { done: [3] }), 2, 'another one is done');
  assert.equal(at({ items }, { done: [2] }, { advance: true }), 3, 'then on to the first that is not');
});

test('without a list, or in a shape not known, nothing is made up', () => {
  for (const call of [{ advance: true }, { done: [1], start: 2 }, {}, undefined]) assert.equal(at(call), undefined);
  for (const list of ['a', [], null, {}, ['a'], [null], [item('')], [item('  \n ')], [item(7)], [{ status: 'pending' }], Array.from({ length: MAX_STEPS + 1 }, () => item('a'))]) {
    assert.equal(at({ items }, { items: list }), undefined, 'a list that cannot be read ends the one before');
  }
  for (const call of [{}, undefined, { advance: false }, { advance: 'true' }, { start: 0 }, { start: 5 }, { start: 1.5 }, { start: '3' }, { done: 2 }, { done: [0, 9, 'x', null] }, { more: 1 }]) {
    assert.equal(at({ items }, call), 2, `stays: ${JSON.stringify(call)}`);
  }
});

test('a step is one short line, never cut in the middle of a character', () => {
  const text = (content: string) => stepsAfter(null, { items: [item(content)] })!.items[0]!.text;
  assert.equal(text('  Build\n\n the   door '), 'Build the door');
  assert.equal(text('a'.repeat(MAX_STEP)), 'a'.repeat(MAX_STEP));
  for (const long of ['😀'.repeat(MAX_STEP + 1), '😀'.repeat(100_000)]) {
    const cut = text(long);
    assert.equal([...cut].length, MAX_STEP);
    assert.ok(cut.endsWith('😀…') && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(cut));
  }
});

test('a call leaves the list it started from alone', () => {
  const before = stepsAfter(null, { items })!;
  const copy = structuredClone(before);
  stepsAfter(before, { advance: true });
  stepsAfter(before, { done: [1, 2, 3, 4] });
  assert.deepEqual(before, copy);
});
