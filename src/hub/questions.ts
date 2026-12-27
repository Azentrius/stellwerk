// Questions Claude Code asks with AskUserQuestion, for the display: read in one strict form, and answered only
// with what the agent offered. The answer goes back as the tool's whole input (`updatedInput`), so it is put
// together here and nowhere else: the questions as they came, and per question the labels that were picked.
// Whatever has another form stays with the app. Pure.
//
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import type { QuestionView } from '../shared/protocol.js';

/** The tool; Claude Code sends it as a PermissionRequest, and a bare allow does not answer it. */
export const QUESTION_TOOL = 'AskUserQuestion';

export const MAX_QUESTION_TEXT = 2000;
export const MAX_LABEL = 200;
export const MAX_DESCRIPTION = 1000;
/** All texts of one request together: more than this nobody reads on a card. */
export const MAX_QUESTIONS_TEXT = 8000;

const filled = (max: number) => z.string().max(max).refine((value) => value.trim() !== '');

// Strict: a field the display does not show (a preview, answers or notes filled in beforehand) must not go
// back unseen under the person's name.
const questionsInput = z.strictObject({
  questions: z
    .array(
      z.strictObject({
        question: filled(MAX_QUESTION_TEXT),
        header: z.string().max(100).default(''),
        multiSelect: z.boolean().default(false),
        options: z.array(z.strictObject({ label: filled(MAX_LABEL), description: z.string().max(MAX_DESCRIPTION).default('') })).min(2).max(4),
      }),
    )
    .min(1)
    .max(4),
});

/** Whether two of the texts read the same, also written with other code points: the answer could belong to either. */
function repeats(texts: string[]): boolean {
  return new Set(texts.map((text) => text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase())).size !== texts.length;
}

/** The questions of a request, or null when they are not in the one form the display answers. */
export function questionsOf(input: Record<string, unknown>): QuestionView[] | null {
  const parsed = questionsInput.safeParse(input);
  if (!parsed.success) return null;
  const { questions } = parsed.data;
  if (repeats(questions.map((q) => q.question))) return null;
  let length = 0;
  for (const { question, header, multiSelect, options } of questions) {
    if (repeats(options.map((o) => o.label))) return null;
    // Several answers go back as one text with commas between them.
    if (multiSelect && options.some((o) => o.label.includes(','))) return null;
    length += question.length + header.length + options.reduce((sum, o) => sum + o.label.length + o.description.length, 0);
  }
  return length > MAX_QUESTIONS_TEXT ? null : questions;
}

/**
 * The answers for what was picked, by question: `choices` holds the numbers of the options, one list per
 * question. Null unless every question has an answer, one where only one is allowed, and each number is one
 * of its options.
 */
export function answersOf(questions: QuestionView[], choices: number[][]): Record<string, string> | null {
  if (choices.length !== questions.length) return null;
  const answers: Array<[string, string]> = [];
  for (const [i, { question, multiSelect, options }] of questions.entries()) {
    const picked = choices[i]!;
    if (picked.length === 0 || (!multiSelect && picked.length > 1) || new Set(picked).size !== picked.length) return null;
    const labels = options.filter((_, n) => picked.includes(n)).map((o) => o.label);
    if (labels.length !== picked.length) return null;
    answers.push([question, labels.join(', ')]);
  }
  // Not by assignment: a question that reads "__proto__" would get lost.
  return Object.fromEntries(answers);
}

/** Whether the answers a tool ran with are those sent from here; null when it does not say with which. */
export function sameAnswers(input: Record<string, unknown> | undefined, sent: Record<string, string>): boolean | null {
  const answers = input?.answers;
  if (typeof answers !== 'object' || answers === null || Array.isArray(answers)) return null;
  const given = Object.entries(answers as Record<string, unknown>);
  const expected = new Map(Object.entries(sent));
  return given.length === expected.size && given.every(([question, value]) => expected.get(question) === (Array.isArray(value) ? value.join(', ') : value));
}
