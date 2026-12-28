// Which sessions are newly done on the display, and the order and the counts that follow from it.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { SessionView } from '../src/shared/protocol.js';
import { waitingLongest } from '../ui/src/due.ts';
import { countsOf, inOrder } from '../ui/src/order.ts';
import { Seen } from '../ui/src/seen.ts';

const session = (id: string, status: SessionView['status'], extra: Partial<SessionView> = {}) =>
  ({ id, status, since: 0, finishedAt: status === 'done' ? 10 : null, background: 0, failed: null, lastActivity: 0, ...extra }) as SessionView;

function storage(value: string | null = null) {
  const store = { value, read: () => store.value, write: (next: string) => void (store.value = next) };
  return store;
}

describe('newly done', () => {
  test('a turn that ends while the display is there, until somebody looks or the next prompt comes', () => {
    const seen = new Seen(storage());
    seen.update([session('a', 'working')]);
    const done = session('a', 'done', { finishedAt: 20 });
    seen.update([done]);
    assert.equal(seen.isNew(done), true);
    seen.look(done);
    assert.equal(seen.isNew(done), false);
    seen.update([session('a', 'working')]);
    const again = session('a', 'done', { finishedAt: 30 });
    seen.update([again]);
    assert.equal(seen.isNew(again), true, 'the next turn counts anew');
  });

  test('a display that remembers nothing takes what is done already as seen', () => {
    const seen = new Seen(storage());
    const old = session('a', 'done');
    assert.equal(seen.isNew(old), false, 'nothing is new before the first state');
    seen.update([old]);
    assert.equal(seen.isNew(old), false);
  });

  test('an error is new until somebody looks, also on a display that remembers nothing', () => {
    const store = storage();
    const failed = session('a', 'done', { failed: 'limit' });
    const seen = new Seen(store);
    seen.update([failed, session('b', 'done')]);
    assert.equal(seen.isNew(failed), true);
    seen.look(failed);
    assert.equal(seen.isNew(failed), false);
    const reloaded = new Seen(store);
    reloaded.update([failed]);
    assert.equal(reloaded.isNew(failed), false, 'nor after a reload');
  });

  test('a reload keeps what is new and what was seen; broken storage counts as none', () => {
    const store = storage();
    const first = new Seen(store);
    first.update([]);
    const [a, b] = [session('a', 'done'), session('b', 'done')];
    first.update([a, b]);
    first.look(a);
    const second = new Seen(store);
    second.update([a, b]);
    assert.deepEqual([second.isNew(a), second.isNew(b)], [false, true]);
    second.update([b]);
    assert.equal(store.value, '[]', 'a session no longer there is forgotten');
    for (const broken of ['{', '{"a":1}', 'null']) {
      const other = new Seen(storage(broken));
      other.update([a]);
      assert.equal(other.isNew(a), false);
    }
  });

  test('a turn that was stopped, waits, or left something running in the background is not newly done', () => {
    const seen = new Seen(storage('[]'));
    const others = [session('stopped', 'done', { finishedAt: null }), session('running', 'done', { background: 1 }), session('asks', 'waiting'), session('ended', 'ended')];
    seen.update(others);
    for (const other of others) assert.equal(seen.isNew(other), false, other.id);
  });
});

describe('the order of the agents', () => {
  const isNew = (s: SessionView) => s.id.startsWith('new');

  test('a permission, an answer, an error, newly done, working, done; within each what has been so the longest first', () => {
    const sessions = [
      session('done old', 'done', { lastActivity: 1 }),
      session('done late', 'done', { lastActivity: 9 }),
      session('works since 3', 'working', { since: 3, lastActivity: 3 }),
      session('works since 1', 'working', { since: 1, lastActivity: 99 }),
      session('new', 'done', { since: 7 }),
      session('new error', 'done', { since: 8, failed: 'provider' }),
      session('known error', 'done', { failed: 'provider', lastActivity: 5 }),
      session('asks since 6', 'waiting', { since: 6 }),
      session('asks since 2', 'waiting', { since: 2 }),
      session('permission', 'permission', { since: 8 }),
      session('unknown', 'unknown', { since: null }),
      session('ended', 'ended'),
    ];
    assert.deepEqual(
      inOrder(sessions, isNew).map((s) => s.id),
      ['permission', 'asks since 2', 'asks since 6', 'new error', 'new', 'works since 1', 'works since 3', 'done late', 'known error', 'done old', 'unknown', 'ended'],
    );
    assert.deepEqual(countsOf(sessions, isNew), { waiting: 3, failed: 1, newlyDone: 1, working: 2 });
  });

  test('since when the longest of all that waits does: open requests and answers due in the app', () => {
    const open = { outcome: null, receivedAt: 5 };
    assert.equal(waitingLongest([], []), null);
    assert.equal(waitingLongest([{ outcome: 'allowed', receivedAt: 1 }, open], [{ waitingSince: 7 }]), 5);
    assert.equal(waitingLongest([open], [{ waitingSince: 3 }, { waitingSince: null }]), 3);
  });
});
