// The lines of the pull request list. Dependabot's make way: those of all repositories stand behind one line
// ("10 dependency updates"), so the ones by people stand out. The line has the worst checks of its pull
// requests and their conflicts, and the time of the newest; a tap opens it and shows them below it, and it
// closes again by itself a while after the last touch (fold.ts). A single one keeps a line of its own. What
// needs somebody comes first: failed checks and conflicts, then what is ready, what still runs, and drafts.
// Without the DOM, so the tests can use it.
//
// SPDX-License-Identifier: Apache-2.0

import type { ChecksState, PullRequestView } from '../../src/shared/protocol.js';

/** The author of Dependabot's pull requests. */
export const DEPENDABOT = 'dependabot[bot]';

export interface UpdatesLine {
  /** What needs somebody first, then in the order the hub gave them: most recently updated first. */
  pulls: PullRequestView[];
  /** How many repositories they are of. */
  repos: number;
  checks: ChecksState;
  conflict: boolean;
  updatedAt: number;
}

export type PullLine = { pull: PullRequestView } | { updates: UpdatesLine };

/** Worst first: one failed run makes the line fail, one still going makes it run. */
const WORST: ChecksState[] = ['failing', 'pending', 'passing', 'none'];

function rank({ draft, checks, conflict }: { draft?: boolean; checks: ChecksState; conflict: boolean }): number {
  if (draft) return 3;
  if (conflict || checks === 'failing') return 0;
  return checks === 'pending' ? 2 : 1;
}

/** The lines of the list; those alike keep the hub's order, most recently updated first. */
export function pullLines(pulls: PullRequestView[]): PullLine[] {
  const ranked = [...pulls].sort((a, b) => rank(a) - rank(b));
  const updates = ranked.filter((pr) => pr.author === DEPENDABOT);
  if (updates.length < 2) return ranked.map((pull) => ({ pull }));
  const line: UpdatesLine = {
    pulls: updates,
    repos: new Set(updates.map((pr) => pr.repo)).size,
    checks: WORST.find((checks) => updates.some((pr) => pr.checks === checks)) ?? 'none',
    conflict: updates.some((pr) => pr.conflict),
    updatedAt: Math.max(...updates.map((pr) => pr.updatedAt)),
  };
  const people = ranked.filter((pr) => pr.author !== DEPENDABOT);
  const before = people.filter((pr) => rank(pr) < rank(line) || (rank(pr) === rank(line) && pr.updatedAt >= line.updatedAt));
  return [...before.map((pull) => ({ pull })), { updates: line }, ...people.filter((pr) => !before.includes(pr)).map((pull) => ({ pull }))];
}

/** How many have failed checks. */
export const failing = (pulls: PullRequestView[]) => pulls.filter((pr) => pr.checks === 'failing').length;
