// Which sessions are newly done: their last turn came to its own end, or to an error, and nobody has looked at them
// on the display since. A tap on a session, or opening it in its app from here, counts as a look; so does its next
// prompt, which ends the state itself. The display alone keeps this, in its tab's storage, so a reload does not
// lose it; the hub is told nothing. Without the DOM, so the tests can use it.
//
// SPDX-License-Identifier: Apache-2.0

import type { SessionView } from '../../src/shared/protocol.js';

export interface Store {
  read(): string | null;
  write(value: string): void;
}

type Turn = Pick<SessionView, 'id' | 'status' | 'finishedAt' | 'background' | 'failed'>;

/** The turn a mark belongs to; null while there is none to mark. What still runs in the background is not done. */
const turnOf = (session: Turn) => (session.status === 'done' && session.finishedAt !== null && session.background === 0 ? `${session.id} ${session.finishedAt}` : null);

export class Seen {
  private readonly store: Store;
  /** The turns looked at; null until the first state of a display that remembers nothing. */
  private turns: Set<string> | null;

  constructor(store: Store) {
    this.store = store;
    this.turns = parse(store.read());
  }

  /**
   * Takes the sessions of a new state. A display that remembers nothing cannot say what was looked at: what is
   * done already counts as seen, but not an error, which is better said twice than never. Turns no longer shown are
   * forgotten.
   */
  update(sessions: Turn[]): void {
    const before = this.turns;
    const kept = sessions.filter((session) => (before === null ? !session.failed : before.has(turnOf(session) ?? '')));
    this.turns = new Set(kept.map(turnOf).filter((turn) => turn !== null));
    if (before === null || this.turns.size !== before.size) this.save();
  }

  isNew(session: Turn): boolean {
    const turn = turnOf(session);
    return turn !== null && this.turns !== null && !this.turns.has(turn);
  }

  /** Somebody looked at the session. */
  look(session: Turn | undefined): void {
    const turn = session ? turnOf(session) : null;
    if (turn === null || this.turns === null || this.turns.has(turn)) return;
    this.turns.add(turn);
    this.save();
  }

  private save(): void {
    this.store.write(JSON.stringify([...(this.turns ?? [])]));
  }
}

function parse(value: string | null): Set<string> | null {
  try {
    const turns: unknown = value === null ? null : JSON.parse(value);
    return Array.isArray(turns) ? new Set(turns.filter((turn) => typeof turn === 'string')) : null;
  } catch {
    return null;
  }
}
