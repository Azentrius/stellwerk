// The agents column: every session on one row, with as few words as it takes. In front its state as an icon
// (states.ts), then its name (bold, on up to two lines) with what tells it from another of the same name; at the
// right an open lock if its mode skips every check, how long, from a minute on, and how full its context is, a
// line whose percentage shows from 80 % on.
// What the icon means and everything else stands in its details, which a tap opens: the state in words, the
// project, the agent with model and effort, the mode, the context, the folder and the tool it used last; the
// next tap closes them. Colour only for what is for somebody: a request, an answer, a turn that ended at an error or
// is newly done; those that wait and those newly done also say their question or last words, and an error its kind.
// The order comes from order.ts. Sessions that ended or rest (resting.ts) make way in one line at the foot, which
// opens on a tap. When the hub knows where (SessionView.openable), the details end with a button that opens the
// session in its app. Each session keeps its element while only its content is drawn anew, and that content takes no
// pointer events, so a tap that meets a render still reaches the session; the button takes its own and stays in place.
//
// SPDX-License-Identifier: Apache-2.0

import type { ContextUsage, SessionView } from '../../src/shared/protocol.js';
import { contextPercent } from './context.ts';
import { el, icon, stateIcon } from './dom.ts';
import type { Texts } from './i18n.ts';
import { meterTone } from './levels.ts';
import { appName, modelName, naming, providerName } from './naming.ts';
import { compacts, modeState, sessionState, state, type State } from './states.ts';
import { visible } from './visible.ts';
import { ago, elapsed } from './time.ts';

/** The sessions' elements by id, and whose details are open. */
export class AgentItems {
  readonly open = new Set<string>();
  private readonly items = new Map<string, HTMLLIElement>();
  private readonly buttons = new Map<string, HTMLButtonElement>();

  /** The element of a session: the same one each time; a tap or Enter or Space on it calls `toggle`. */
  item(id: string, toggle: (id: string) => void): HTMLLIElement {
    let item = this.items.get(id);
    if (!item) {
      item = el('li');
      item.dataset.session = id;
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.addEventListener('click', () => toggle(id));
      item.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) toggle(id);
      });
      this.items.set(id, item);
    }
    return item;
  }

  /**
   * The button in a session's open details that opens it in its app: the same one each time. A tap, Enter or
   * Space on it calls `open` and does not fold the details.
   */
  openButton(id: string, label: string, open: (id: string) => void): HTMLButtonElement {
    let button = this.buttons.get(id);
    if (!button) {
      button = el('button', 'az-btn az-btn--secondary btn agent__open');
      button.type = 'button';
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        open(id);
      });
      button.addEventListener('keydown', (event) => event.stopPropagation());
      this.buttons.set(id, button);
    }
    if (button.dataset.label !== label) {
      button.dataset.label = label;
      button.replaceChildren(icon('external-link-alt'), document.createTextNode(label));
    }
    return button;
  }

  /** Forgets the elements (and open details) of sessions no longer shown. */
  keep(ids: Set<string>): void {
    for (const id of this.items.keys()) {
      if (ids.has(id)) continue;
      this.items.delete(id);
      this.buttons.delete(id);
      this.open.delete(id);
    }
  }
}

/**
 * The sessions, those at rest behind `line`: its word says how many, and they show below it while it is
 * open. The line is the same element each time and stays in the list while the entries around it are drawn
 * anew, so a focus on it and a press or key still held on it outlast every render.
 */
export function renderAgents(
  list: HTMLElement,
  sessions: { active: SessionView[]; resting: SessionView[] },
  line: { item: HTMLLIElement; button: HTMLButtonElement; open: boolean },
  agents: { items: AgentItems; toggle: (id: string) => void; open: (id: string) => void; isNew: (session: SessionView) => boolean; extras: ReadonlyMap<string, string> },
  now: number,
  texts: Texts,
): void {
  const count = sessions.resting.length;
  line.item.hidden = count === 0;
  // Its content only when it changes, so a tap on it meets the same nodes it started on.
  const newlyDone = sessions.resting.filter(agents.isNew).length;
  const shown = `${line.open} ${count} ${newlyDone}`;
  if (line.button.dataset.shown !== shown) {
    line.button.dataset.shown = shown;
    line.button.setAttribute('aria-expanded', String(line.open));
    line.button.replaceChildren(icon(line.open ? 'angle-down' : 'angle-right'), line.open ? texts.restingHide : texts.restingMore(count, newlyDone));
  }
  agents.items.keep(new Set([...sessions.active, ...sessions.resting].map((s) => s.id)));
  const fill = (session: SessionView) => {
    const item = agents.items.item(session.id, agents.toggle);
    const open = agents.items.open.has(session.id);
    const fresh = agentEntry(session, agents.extras.get(session.id) ?? '', agents.isNew(session), open, now, texts);
    item.className = `${fresh.className} agent--tappable`;
    item.title = fresh.title;
    item.setAttribute('aria-expanded', String(open));
    // The button stays where it is over the renders, so a press on it is not lost; what is before it is new.
    const button = open && session.openable ? agents.items.openButton(session.id, texts.openIn(appName(session, texts)), agents.open) : null;
    for (const child of [...item.childNodes]) if (child !== button) child.remove();
    item.prepend(...fresh.childNodes, ...(open ? [agentDetails(session, agents.isNew(session), now, texts)] : []));
    if (button && button.parentElement !== item) item.append(button);
    return item;
  };
  const before = sessions.active.map(fill);
  const after = line.open ? sessions.resting.map(fill) : [];
  // Taken out and put back, an element would lose the focus and end a press on it without a click: only
  // what goes away is removed, and only what is out of place is moved, around the line, which never is.
  const keep = new Set<Element>([...before, line.item, ...after]);
  for (const child of [...list.children]) if (!keep.has(child)) child.remove();
  if (line.item.parentElement !== list) list.append(line.item);
  let place = list.firstElementChild;
  for (const item of before) {
    if (item === place) place = place.nextElementSibling;
    else list.insertBefore(item, place);
  }
  place = line.item.nextElementSibling;
  for (const item of after) {
    if (item === place) place = place.nextElementSibling;
    else list.insertBefore(item, place);
  }
}

/** A session's details, below its row: what its icon means, and everything the row leaves out. */
function agentDetails(session: SessionView, newlyDone: boolean, now: number, texts: Texts): HTMLDListElement {
  const list = el('dl', 'agent__details');
  const row = (term: string, value: string, mono = false) => {
    const node = el('dd', mono ? 'az-mono' : undefined, value);
    list.append(el('dt', undefined, term), node);
    return node;
  };
  const { shown, since } = stateOf(session, newlyDone, now, texts);
  row(texts.details.state, `${shown.text} · ${elapsed(now - since, texts)}`);
  if (session.project) row(texts.details.project, session.project);
  const agent = [providerName(session.provider, session.terminal, texts), session.inT3 ? texts.t3Code : '', session.model ? modelName(session.model) : '', session.effort ? effortName(session.effort, texts) : ''];
  row(texts.details.agent, agent.filter(Boolean).join(' · '));
  if (session.mode) {
    const node = row(texts.details.mode, texts.modes[session.mode].long);
    const mode = modeState(session.mode, texts);
    if (mode) node.prepend(stateIcon(mode));
  }
  // Cursor tells neither its context nor its tools, and not when it waits: said once, in place of two empty rows.
  const silent = session.provider === 'cursor';
  const usage = session.context;
  if (!silent) row(
    texts.details.context,
    usage ? texts.details.contextOf(texts.number(usage.used / 1000, 0), texts.number(usage.size / 1000, 0), texts.number(contextPercent(usage) ?? 0, 0)) : texts.details.unknown,
  );
  if (session.compacted) row(texts.details.compacted, `${ago(now - session.compacted.at, texts)} · ${session.compacted.manual ? texts.details.byHand : texts.details.byItself}`);
  if (session.subagents > 0) row(texts.details.subagents, texts.number(session.subagents, 0));
  if (session.background > 0) row(texts.details.background, texts.details.stillRunning(session.background));
  if (session.stopped) row(texts.details.lastTurn, texts.details.stoppedBy[session.stopped]);
  if (session.denied) row(texts.details.denied, `${session.denied.name} · ${ago(now - session.denied.at, texts)}`);
  // Where the agent keeps a list, its step says more than the last tool.
  if (session.step) row(texts.details.step, session.step.of > 1 ? texts.details.stepOf(session.step.number, session.step.of, session.step.text) : session.step.text);
  else if (!silent) row(texts.details.lastTool, session.lastTool ? `${session.lastTool.name} · ${ago(now - session.lastTool.at, texts)}` : texts.details.none);
  row(texts.details.folder, session.cwd, true);
  row(texts.details.session, session.id.slice(0, 8), true);
  if (silent) row(texts.details.note, texts.details.cursorSilent);
  return list;
}

/** From this on a row says how long: seconds that count up on every row are nothing but unrest. */
const TIME_SHOWN_AFTER_MS = 60_000;

function agentEntry(session: SessionView, extra: string, newlyDone: boolean, open: boolean, now: number, texts: Texts): HTMLLIElement {
  const item = el('li', `entry agent agent--${session.status}`);
  item.title = visible(session.cwd);
  const { shown, since } = stateOf(session, newlyDone, now, texts);
  const line = el('span', 'entry__line');
  line.append(el('span', 'entry__name', naming(session.project, session.title, session.id).name));
  if (extra) line.append(el('span', 'entry__extra', extra));
  const aside = el('span', 'agent__aside');
  const mode = modeState(session.mode, texts);
  if (mode && session.status !== 'ended') aside.append(stateIcon(mode));
  if (now - since >= TIME_SHOWN_AFTER_MS) aside.append(el('span', 'entry__time', elapsed(now - since, texts)));
  // Empty it would still take the gap in front of it from the name.
  if (aside.childElementCount > 0) line.append(aside);
  item.append(stateIcon(shown), line, contextMeter(session.context, texts));
  const words = wordsOf(session, newlyDone, open, texts);
  if (words) item.append(el('span', open ? 'agent__words agent__words--whole' : 'agent__words', words));
  return item;
}

/**
 * The state and since when: what waits since it does, what is newly done or ended at an error since then, a compaction
 * since it began, the others since their last event.
 */
function stateOf(session: SessionView, newlyDone: boolean, now: number, texts: Texts): { shown: State; since: number } {
  const compacting = compacts(session, now);
  const waits = session.status === 'permission' || session.status === 'waiting';
  return {
    shown: compacting ? state('neutral', texts.compacting, 'exchange-alt') : sessionState(session, newlyDone, texts),
    since: (waits ? session.since : compacting ? session.compacting : newlyDone || session.failed ? session.finishedAt : null) ?? session.lastActivity,
  };
}

/**
 * What the session says: its question, or the last words of its turn while it waits, is newly done or opened; of a
 * turn that ended at an error why, and opened the app's message.
 */
function wordsOf(session: SessionView, newlyDone: boolean, open: boolean, texts: Texts): string | null {
  if (session.status === 'waiting') return session.question ?? session.lastWords;
  // The app's own message is text from outside, so the row says the kind of error in the display's words.
  if (session.failed && !open) return newlyDone ? texts.failures[session.failed] : null;
  return newlyDone || open ? session.lastWords : null;
}

function effortName(effort: string, texts: Texts): string {
  return texts.efforts[effort] ?? effort;
}

/**
 * How full the context is: a thin line, and over it the percentage once it needs attention. Its words are its
 * name and tooltip. While not known, nothing shows.
 */
function contextMeter(usage: ContextUsage | null, texts: Texts): HTMLSpanElement {
  const percent = contextPercent(usage);
  const tone = meterTone(percent);
  const node = el('span', percent === null ? 'meter meter--unknown' : tone === 'neutral' ? 'meter' : `meter meter--${tone}`);
  const name = percent === null ? texts.contextUnknown : texts.context(`${texts.number(percent, 0)} %`);
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', name);
  node.title = name;
  const bar = el('span', 'meter__bar');
  const fill = el('span', 'meter__fill');
  fill.style.transform = `scaleX(${(percent ?? 0) / 100})`;
  bar.append(fill);
  if (percent !== null && tone !== 'neutral') node.append(el('span', 'meter__value', `${texts.number(percent, 0)} %`));
  node.append(bar);
  return node;
}
