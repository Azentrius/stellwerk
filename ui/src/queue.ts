// The cards in "waiting for you": one per permission request or question, permissions first, then the oldest on top.
// Cards are kept by id and updated in place, so an opened fold stays open. Allow counts only for what the person saw: a command longer
// than its box has to be read to its end first, and a card that has only just come under the finger takes no
// tap.
//
// SPDX-License-Identifier: Apache-2.0

import type { Decision, PermissionView } from '../../src/shared/protocol.js';
import { naming, providerName } from './naming.ts';
import { el, fadeWhileMore, icon, label } from './dom.ts';
import type { Texts } from './i18n.ts';
import { leadingRequest } from './leading.ts';
import { reminds } from './due.ts';
import { Questions } from './question.ts';
import { answerNote, questionState } from './states.ts';
import { duration } from './time.ts';
import { renderToolInput } from './tool-input.ts';
import { visible } from './visible.ts';

/** How long a card that came or moved takes no tap: a finger already on its way was meant for something else. */
const STEADY_MS = 600;

interface Card {
  view: PermissionView;
  root: HTMLElement;
  wait: HTMLElement;
  bar: HTMLElement;
  outcome: HTMLElement;
  buttons: HTMLButtonElement[];
  /** The card's main button: Allow, or Send below questions. */
  allow: HTMLButtonElement;
  /** What the agent asks; null for a permission. */
  questions: Questions | null;
  /** Below the questions: what an answer means for what the agent may do. */
  note: HTMLElement;
  /** Whose agent and the project, and the third button's word: both differ for Codex' command line. */
  project: HTMLElement;
  appLabel: Text;
  /** A decision was sent and its answer is still out. */
  busy: boolean;
  /** What stands open on the card in a box that scrolls (a command, parameters); folded parts say so themselves. */
  code: HTMLElement | null;
  /** Below that box while it holds more than fits: says so, and a tap shows the next part. */
  more: HTMLButtonElement;
  /** The end of that box was in view. */
  read: boolean;
  /** Until then it holds text that was not in view, and Allow waits. */
  unread: boolean;
  /** From when on the card takes taps, on the clock of the events (performance.now()). */
  steadyAt: number;
}

export class QueueView {
  private readonly list: HTMLElement;
  private readonly texts: Texts;
  private readonly onDecide: (id: string, decision: Decision) => void;
  private readonly onAnswer: (id: string, choices: number[][]) => void;
  /** A tap on a card that had only just come there: it did nothing, which the display says. */
  private readonly onTooSoon: () => void;
  private readonly cards = new Map<string, Card>();
  private connected = false;
  /** When the last press on a card began. */
  private pressedAt = 0;

  constructor(
    list: HTMLElement,
    texts: Texts,
    onDecide: (id: string, decision: Decision) => void,
    onAnswer: (id: string, choices: number[][]) => void,
    onTooSoon: () => void,
  ) {
    this.list = list;
    this.texts = texts;
    this.onDecide = onDecide;
    this.onAnswer = onAnswer;
    this.onTooSoon = onTooSoon;
    list.addEventListener('pointerdown', (event) => (this.pressedAt = event.timeStamp), { passive: true });
    list.addEventListener('click', (event) => this.onClick(event));
    // Neither bubbles: a box scrolls, a fold opens.
    for (const type of ['scroll', 'toggle']) list.addEventListener(type, (event) => this.onLook(event), { capture: true, passive: true });
  }

  /** Shows the requests; returns the ids of open requests that are new on the display. */
  update(permissions: PermissionView[], connected: boolean): string[] {
    this.connected = connected;
    const added: string[] = [];
    this.changing(() => this.place(permissions, added));
    return added;
  }

  private place(permissions: PermissionView[], added: string[]): void {
    const seen = new Set<string>();
    permissions.forEach((view, position) => {
      seen.add(view.id);
      let card = this.cards.get(view.id);
      if (!card) {
        card = this.createCard(view);
        this.cards.set(view.id, card);
        if (view.outcome === null) added.push(view.id);
      }
      card.view = view;
      // Without the hub nobody knows whether the tap arrived; if it did, the next state says so.
      if (view.outcome !== null || !this.connected) card.busy = false;
      this.refresh(card);
      if (this.list.children[position] !== card.root) this.list.insertBefore(card.root, this.list.children[position] ?? null);
    });
    for (const [id, card] of this.cards) {
      if (!seen.has(id)) {
        card.root.remove();
        this.cards.delete(id);
      }
    }
    const leading = leadingRequest(permissions);
    for (const card of this.cards.values()) {
      const filled = card.view.id === leading;
      card.allow.classList.toggle('az-btn--primary', filled);
      card.allow.classList.toggle('az-btn--secondary', !filled);
    }
    this.list.hidden = permissions.length === 0;
  }

  /** Makes a change to the cards; one that came or whose buttons moved with it takes no tap for a moment. */
  private changing(change: () => void): void {
    const top = (card: Card) => card.allow.getBoundingClientRect().top;
    const before = new Map([...this.cards.values()].map((card) => [card, top(card)]));
    change();
    const steadyAt = performance.now() + STEADY_MS;
    for (const card of this.cards.values()) {
      if (Math.abs(top(card) - (before.get(card) ?? Infinity)) >= 1) card.steadyAt = steadyAt;
    }
  }

  /** The cards came under the finger from elsewhere: the page turned to them, or what lay over them went. */
  moved(): void {
    for (const card of this.cards.values()) card.steadyAt = performance.now() + STEADY_MS;
  }

  /** The decision was not taken (already decided elsewhere): the card can be used again. */
  release(id: string): void {
    const card = this.cards.get(id);
    if (!card) return;
    card.busy = false;
    this.refresh(card);
  }

  openCount(): number {
    let count = 0;
    for (const card of this.cards.values()) if (card.view.outcome === null) count++;
    return count;
  }

  /**
   * Running wait time and the bar that shows how much of the hold time is left; a card that has waited
   * `remindAfterMs` pulses.
   */
  tick(now: number, remindAfterMs = 0): void {
    for (const card of this.cards.values()) {
      const { view } = card;
      if (view.outcome !== null) continue;
      card.wait.textContent = duration(now - view.receivedAt);
      const total = view.holdUntil - view.receivedAt;
      const left = total > 0 ? Math.min(1, Math.max(0, (view.holdUntil - now) / total)) : 0;
      card.bar.style.transform = `scaleX(${left})`;
      card.root.classList.toggle('card--remind', reminds(view, remindAfterMs, now));
    }
  }

  /**
   * Looks which commands go on below their box: at each render, once the cards show (without a place on the
   * page nothing has a height), and with time, as it depends on the fonts and the window too.
   */
  look(): void {
    this.changing(() => {
      for (const card of this.cards.values()) this.measure(card);
    });
  }

  /** Whether the card's box holds more than was in view so far: then it says so, and Allow waits. */
  private measure(card: Card): void {
    for (const box of card.root.querySelectorAll<HTMLElement>('.code')) fadeWhileMore(box, 'code--more');
    const { code, more } = card;
    if (!code) return;
    const long = code.scrollHeight - code.clientHeight > 4;
    if (long && !code.classList.contains('code--more')) card.read = true;
    card.unread = long && !card.read;
    // For the keyboard. The line below keeps its room once the end was in view, so the buttons stay in place.
    if (long) code.tabIndex = 0;
    more.hidden = !long;
    if (!card.unread && document.activeElement === more) code.focus({ preventScroll: true });
    more.classList.toggle('card__more--done', !card.unread);
    this.enable(card);
  }

  private enable(card: Card): void {
    const off = card.view.outcome !== null || card.busy || !this.connected;
    const wait = card.unread || card.questions?.complete() === false;
    for (const button of card.buttons) button.disabled = off || (button === card.allow && wait);
    card.questions?.enable(!off);
  }

  private createCard(view: PermissionView): Card {
    const t = this.texts;
    const root = el('article', view.questions ? 'az-card card card--question' : 'az-card card');
    root.dataset.id = view.id;

    // As in the agents column: the session's name on top, the project below.
    const { name } = naming(view.project, view.title, view.sessionId);
    const head = el('header', 'card__head');
    const line = el('p', 'card__line');
    const wait = el('span', 'card__wait');
    const what = view.questions ? label(questionState(t)) : el('span', 'card__tool', view.tool);
    line.append(el('span', 'card__name', name), el('span', 'card__sep', '·'), what, wait);
    head.append(line);
    const projectLine = el('p', 'card__project');
    head.append(projectLine);
    const questions = view.questions ? new Questions(view.questions, t) : null;
    const input = questions?.root ?? renderToolInput(view.tool, view.input, view.mcpServer, t);
    const code = input.querySelector<HTMLElement>(':scope > .code');
    const more = el('button', 'card__more');
    more.type = 'button';
    more.hidden = true;
    more.append(icon('angle-down'), document.createTextNode(t.readOn));
    code?.after(more);
    const note = el('p', 'card__note');
    note.hidden = questions === null;
    root.append(head, input, note);

    const hold = el('div', 'card__hold');
    const bar = el('span', 'card__hold-bar');
    hold.append(bar);
    root.append(hold);

    // Allow is the card's main action; deny and leaving it to the app are outlined. All start outlined:
    // update fills the Allow of the oldest open request only.
    const actions = el('div', 'card__actions');
    const choices = [
      ['allow', t.allow, 'check'],
      ['deny', t.deny, 'times'],
      ['app', t.inApp, 'external-link-alt'],
    ] as const;
    const answers = [
      ['answer', t.send, 'check'],
      ['app', t.inApp, 'external-link-alt'],
    ] as const;
    const buttons = (questions ? answers : choices).map(([decision, text, iconName]) => {
      const button = el('button', 'az-btn az-btn--secondary btn');
      button.type = 'button';
      button.dataset.decision = decision;
      button.append(icon(iconName), document.createTextNode(text));
      return button;
    });
    actions.append(...buttons);
    const outcome = el('p', 'card__outcome');
    // In the same place, so a decided card is as high as before and those below it stay where they are.
    const foot = el('div', 'card__foot');
    foot.append(actions, outcome);
    root.append(foot);
    const appLabel = buttons.at(-1)!.lastChild as Text;
    return { view, root, wait, bar, outcome, buttons, allow: buttons[0]!, questions, note, busy: false, project: projectLine, appLabel, code, more, read: false, unread: false, steadyAt: 0 };
  }

  private refresh(card: Card): void {
    const t = this.texts;
    // Known only after the first read of the session's transcript, so it can change while the card stands.
    const { project } = naming(card.view.project, card.view.title, card.view.sessionId);
    card.project.textContent = visible([providerName(card.view.provider, card.view.terminal, t), project].filter(Boolean).join(' · '));
    card.appLabel.data = card.view.terminal ? t.inTerminal : t.inApp;
    // The mode can change while the question stands.
    if (card.questions) card.note.replaceChildren(label(answerNote(card.view.mode, t)));
    const settled = card.view.outcome !== null;
    if (settled) card.questions?.set(card.view.choices ?? []);
    card.root.classList.toggle('card--settled', settled);
    if (settled) card.root.classList.remove('card--remind');
    card.outcome.textContent = settled ? this.texts.outcome[card.view.outcome!] : '';
    this.enable(card);
    if (settled && card.view.resolvedAt !== null) card.wait.textContent = duration(card.view.resolvedAt - card.view.receivedAt);
  }

  private cardOf(target: EventTarget | null): Card | undefined {
    const id = target instanceof Element ? target.closest<HTMLElement>('.card')?.dataset.id : undefined;
    return id ? this.cards.get(id) : undefined;
  }

  private onLook(event: Event): void {
    const card = this.cardOf(event.target);
    if (card) this.measure(card);
  }

  private onClick(event: MouseEvent): void {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    const card = this.cardOf(button);
    if (!button || button.disabled || !card || card.view.outcome !== null) return;
    if (button === card.more) {
      // The next part, with the lines under the fade once more on top.
      const line = parseFloat(getComputedStyle(card.code!).lineHeight) || 0;
      card.code!.scrollBy({ top: card.code!.clientHeight - 2 * line });
      return;
    }
    if (!button.dataset.decision && !button.dataset.option) return;
    // A key presses the button that has the focus, wherever it is by now; a finger what is under it.
    if (event.detail > 0 && this.pressedAt < card.steadyAt) return this.onTooSoon();
    if (button.dataset.option) {
      card.questions?.pick(button);
      return this.enable(card);
    }
    this.measure(card);
    if (button.disabled) return;
    card.busy = true;
    this.refresh(card);
    if (button === card.allow && card.questions) this.onAnswer(card.view.id, card.questions.choices());
    else this.onDecide(card.view.id, button.dataset.decision as Decision);
  }
}
