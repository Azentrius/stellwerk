// What stands on a card when the agent asks something: every question with all its answers, written out, so
// nothing of what is answered stays unseen. A tap picks an answer; the card's Send button sends them all.
// Nothing is picked beforehand, and an answer never looks like a decision on a permission.
//
// SPDX-License-Identifier: Apache-2.0

import type { QuestionView } from '../../src/shared/protocol.js';
import { el, icon, label } from './dom.ts';
import type { Texts } from './i18n.ts';
import { state } from './states.ts';
import { hasHidden } from './visible.ts';

export class Questions {
  readonly root: HTMLElement;
  private readonly questions: QuestionView[];
  private readonly picked: Array<Set<number>>;
  private readonly options: HTMLButtonElement[][] = [];

  constructor(questions: QuestionView[], texts: Texts) {
    this.questions = questions;
    this.picked = questions.map(() => new Set());
    this.root = el('div', 'questions');
    if (hasHidden(questions)) {
      const note = el('p', 'input__hidden');
      note.append(label(state('warning', texts.hiddenCharacters)));
      this.root.append(note);
    }
    questions.forEach((q, i) => {
      const group = el('section', 'question');
      group.setAttribute('role', 'group');
      const text = el('p', 'question__text', q.question);
      if (q.header) group.append(el('p', 'question__header', q.header));
      group.append(text);
      if (q.multiSelect) group.append(el('p', 'question__several', texts.severalAnswers));
      group.setAttribute('aria-label', text.textContent ?? '');
      const row = q.options.map((option, n) => {
        const button = el('button', `option${q.multiSelect ? ' option--several' : ''}`);
        button.type = 'button';
        button.dataset.question = String(i);
        button.dataset.option = String(n);
        const mark = el('span', 'option__mark');
        mark.append(icon('check'));
        const words = el('span', 'option__words');
        words.append(el('span', 'option__label', option.label));
        if (option.description) words.append(el('span', 'option__description', option.description));
        button.append(mark, words);
        return button;
      });
      this.options.push(row);
      group.append(...row);
      this.root.append(group);
    });
    this.show();
  }

  /** Picks the answer of a button, or takes it back where several are allowed. */
  pick(button: HTMLButtonElement): void {
    const i = Number(button.dataset.question);
    const n = Number(button.dataset.option);
    const picked = this.picked[i];
    if (!picked) return;
    if (!this.questions[i]!.multiSelect) picked.clear();
    if (!picked.delete(n)) picked.add(n);
    this.show();
  }

  /** Once it is over: the answers that were sent, also from another display; none when the app decided. */
  set(choices: number[][]): void {
    this.questions.forEach((_, i) => (this.picked[i] = new Set(choices[i])));
    this.show();
  }

  /** The numbers picked, per question. */
  choices(): number[][] {
    return this.picked.map((numbers) => [...numbers].sort((a, b) => a - b));
  }

  /** Every question has an answer. */
  complete(): boolean {
    return this.picked.every((numbers) => numbers.size > 0);
  }

  enable(on: boolean): void {
    for (const button of this.options.flat()) button.disabled = !on;
  }

  private show(): void {
    this.options.forEach((row, i) => row.forEach((button, n) => button.setAttribute('aria-pressed', String(this.picked[i]!.has(n)))));
  }
}
