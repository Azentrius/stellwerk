// Open pull requests of the configured owner, two lines each: the title and how long ago it was updated, below
// it the repository and number and what there is to say (a conflict with its base, a draft, its checks). In front
// the state as an icon (failed, in conflict, passed, running; none leaves the place empty). What needs somebody
// comes first, and Dependabot's of all repositories stand behind one line, which a tap opens (updates.ts). A tap
// on a pull request opens it in the default browser. While a card waits above, the whole list stands behind one
// line at the foot of the column.
//
// SPDX-License-Identifier: Apache-2.0

import type { PullRequestView } from '../../src/shared/protocol.js';
import { el, icon, stateIcon } from './dom.ts';
import type { Texts } from './i18n.ts';
import { checksState, state, type State } from './states.ts';
import type { TapEntry, TapList } from './taps.ts';
import { ago } from './time.ts';
import { failing, pullLines } from './updates.ts';

/** The key of a pull request in its list, which a tap hands back. */
export const pullKey = (pr: Pick<PullRequestView, 'repo' | 'number'>) => `${pr.repo}#${pr.number}`;

/** The key of the line of Dependabot's pull requests (a repository's name has no colon). */
export const UPDATES_KEY = 'updates:';

/** `open`: the line of Dependabot's pull requests is open, and they stand below it. */
export function renderPulls(list: HTMLElement, taps: TapList, pulls: PullRequestView[], open: boolean, now: number, texts: Texts): void {
  const entries: TapEntry[] = [];
  for (const line of pullLines(pulls)) {
    if ('pull' in line) {
      entries.push(pullEntry(line.pull, false, now, texts));
      continue;
    }
    const { pulls: updates, repos, updatedAt } = line.updates;
    const failed = failing(updates);
    const words = [texts.projects(repos), failed > 0 ? texts.failed(failed) : checksWord(line.updates, texts), line.updates.conflict ? texts.conflict : ''];
    const fresh = pullItem('pull--updates', texts.updates(updates.length), words, markOf(line.updates, texts), updatedAt, now, texts);
    fresh.querySelector('.entry__name')!.prepend(icon(open ? 'angle-down' : 'angle-right'));
    entries.push({ key: UPDATES_KEY, fresh, tappable: true, hint: open ? texts.hideUpdates : texts.showUpdates, expanded: open });
    if (open) entries.push(...updates.map((pr) => pullEntry(pr, true, now, texts)));
  }
  taps.render(list, entries);
}

/** The line behind which the list stands while a card waits: how many, and how many of them failed. */
export function renderPullsToggle(button: HTMLButtonElement, pulls: PullRequestView[], open: boolean, texts: Texts): void {
  const failed = failing(pulls);
  const shown = `${open} ${pulls.length} ${failed}`;
  if (button.dataset.shown === shown) return;
  button.dataset.shown = shown;
  button.setAttribute('aria-expanded', String(open));
  button.replaceChildren(icon(open ? 'angle-down' : 'angle-right'), texts.pullsMore(pulls.length));
  if (failed === 0) return;
  const note = el('span', 'fold-line__note');
  note.append(icon('exclamation-circle'), texts.failed(failed));
  button.append(note);
}

/** A pull request's entry; `nested` below the line of Dependabot's. */
function pullEntry(pr: PullRequestView, nested: boolean, now: number, texts: Texts): TapEntry {
  const words = [`${pr.repo} #${pr.number}`, pr.conflict ? texts.conflict : '', pr.draft ? texts.draft : '', checksWord(pr, texts)];
  const className = `${pr.draft ? 'pull--draft' : ''}${nested ? ' pull--nested' : ''}`;
  return { key: pullKey(pr), fresh: pullItem(className, pr.title, words, markOf(pr, texts), pr.updatedAt, now, texts), tappable: true, hint: texts.openPull };
}

function pullItem(className: string, title: string, words: string[], mark: State, updatedAt: number, now: number, texts: Texts): HTMLLIElement {
  const item = el('li', `entry pull ${className}`.trim());
  const top = el('span', 'entry__line');
  top.append(el('span', 'entry__name', title), el('span', 'entry__time', ago(now - updatedAt, texts)));
  const bottom = el('span', 'entry__line');
  bottom.append(el('span', 'entry__details', words.filter(Boolean).join(' · ')));
  item.append(stateIcon(mark), top, bottom);
  return item;
}

type Checked = Pick<PullRequestView, 'checks' | 'conflict'>;

/** The icon in front: failed checks before a conflict, a conflict before the rest. */
const markOf = (pr: Checked, texts: Texts): State => (pr.conflict && pr.checks !== 'failing' ? state('warning', texts.conflict) : checksState(pr.checks, texts));
const checksWord = (pr: Checked, texts: Texts) => (pr.checks === 'none' ? '' : texts.checks[pr.checks]);
