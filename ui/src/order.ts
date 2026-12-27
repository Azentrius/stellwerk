// The order of the agents column and what its title says. First who needs somebody: a permission, then an
// answer; then what is newly done, what works, what is done. Within each group the one that has been so the
// longest comes first, so those that work keep their places while their events come in. Without the DOM, so the
// tests can use it.
//
// SPDX-License-Identifier: Apache-2.0

import type { SessionStatus, SessionView } from '../../src/shared/protocol.js';

const RANK: Record<SessionStatus, number> = { permission: 0, waiting: 1, working: 3, done: 4, unknown: 5, ended: 6 };
const NEWLY_DONE = 2;

export function inOrder(sessions: SessionView[], isNew: (session: SessionView) => boolean): SessionView[] {
  const placed = sessions.map((session) => ({ session, rank: isNew(session) ? NEWLY_DONE : RANK[session.status] }));
  return placed
    .sort((a, b) => a.rank - b.rank || (a.rank <= RANK.working ? (a.session.since ?? 0) - (b.session.since ?? 0) : b.session.lastActivity - a.session.lastActivity))
    .map((p) => p.session);
}

export interface Counts {
  waiting: number;
  newlyDone: number;
  working: number;
}

export function countsOf(sessions: SessionView[], isNew: (session: SessionView) => boolean): Counts {
  return {
    waiting: sessions.filter((s) => s.status === 'permission' || s.status === 'waiting').length,
    newlyDone: sessions.filter(isNew).length,
    working: sessions.filter((s) => s.status === 'working').length,
  };
}
