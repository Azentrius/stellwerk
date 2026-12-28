// The order of the agents column and what its title says. First who needs somebody: a permission, then an
// answer; then what ended at an error and what is newly done, both until somebody looked, what works, what is done. Within each group the one that has been so the
// longest comes first, so those that work keep their places while their events come in. Without the DOM, so the
// tests can use it.
//
// SPDX-License-Identifier: Apache-2.0

import type { SessionStatus, SessionView } from '../../src/shared/protocol.js';

const RANK: Record<SessionStatus, number> = { permission: 0, waiting: 1, working: 4, done: 5, unknown: 6, ended: 7 };
const FAILED = 2;
const NEWLY_DONE = 3;

export function inOrder(sessions: SessionView[], isNew: (session: SessionView) => boolean): SessionView[] {
  const placed = sessions.map((session) => ({ session, rank: isNew(session) ? (session.failed ? FAILED : NEWLY_DONE) : RANK[session.status] }));
  return placed
    .sort((a, b) => a.rank - b.rank || (a.rank <= RANK.working ? (a.session.since ?? 0) - (b.session.since ?? 0) : b.session.lastActivity - a.session.lastActivity))
    .map((p) => p.session);
}

export interface Counts {
  waiting: number;
  /** Ended at an error nobody looked at yet. */
  failed: number;
  newlyDone: number;
  working: number;
}

export function countsOf(sessions: SessionView[], isNew: (session: SessionView) => boolean): Counts {
  return {
    waiting: sessions.filter((s) => s.status === 'permission' || s.status === 'waiting').length,
    failed: sessions.filter((s) => s.failed && isNew(s)).length,
    newlyDone: sessions.filter((s) => !s.failed && isNew(s)).length,
    working: sessions.filter((s) => s.status === 'working').length,
  };
}
