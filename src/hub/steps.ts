// The list of steps the Claude desktop app keeps for a turn: the agent writes it and moves it on with a tool of
// the app. The hub follows its calls to say which step a session is at. Only this one tool's input is read, as
// showing it is what it is for. Pure. The steps are in memory only: they are in no file and no log.
//
// The tool is documented nowhere. Its calls, as they came up to December 2026:
//   {items: [{content, status: "pending" | "in_progress" | "completed"}], scope, intro}   a new list
//   {advance: true}                                                                       on to the next step
//   {done: [1, 2], start: 3}, each also alone                                             by number, from 1 on
// Anything else leaves the list as it is; a list in another shape is none.
//
// SPDX-License-Identifier: Apache-2.0

/** The desktop app's tool for the list of steps. */
export const STEPS_TOOL = 'mcp__ccd_turn__update_plan';
/** The most steps of a list; a longer one is not shown. */
export const MAX_STEPS = 50;
/** The most characters of a step the hub keeps. */
export const MAX_STEP = 120;

export interface Steps {
  items: ReadonlyArray<{ text: string; done: boolean }>;
  /** Index of the step in progress; null when none is. */
  current: number | null;
}

/** The list after a call of the tool; null when none is known. */
export function stepsAfter(steps: Steps | null, input: Record<string, unknown> | undefined): Steps | null {
  if (!input) return steps;
  if ('items' in input) return listOf(input.items);
  if (!steps) return null;
  const { items, current } = steps;
  if (input.advance === true) {
    const moved = finish(items, current === null ? [] : [current]);
    const next = moved.findIndex((item, i) => !item.done && (current === null || i > current));
    return { items: moved, current: next < 0 ? null : next };
  }
  const done = (Array.isArray(input.done) ? input.done : []).flatMap((n) => indexOf(n, items.length));
  const [start] = indexOf(input.start, items.length);
  if (done.length === 0 && start === undefined) return steps;
  return { items: finish(items, done), current: start ?? (current !== null && done.includes(current) ? null : current) };
}

function listOf(value: unknown): Steps | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STEPS) return null;
  const items: Array<{ text: string; done: boolean }> = [];
  let current: number | null = null;
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { content, status } = entry as Record<string, unknown>;
    const text = typeof content === 'string' ? cut(content.replace(/\s+/g, ' ').trim()) : '';
    if (text === '') return null;
    if (status === 'in_progress') current ??= items.length;
    items.push({ text, done: status === 'completed' });
  }
  return { items, current };
}

/** A step's number, counted from 1, as an index; nothing when there is no such step. */
function indexOf(number: unknown, length: number): number[] {
  return typeof number === 'number' && Number.isInteger(number) && number >= 1 && number <= length ? [number - 1] : [];
}

function finish(items: Steps['items'], done: readonly number[]): Steps['items'] {
  return items.map((item, i) => (done.includes(i) ? { ...item, done: true } : item));
}

/** At most MAX_STEP characters, never half of one; what is left out shows as "…". */
function cut(text: string): string {
  const characters = [...text.slice(0, MAX_STEP * 4)];
  return characters.length <= MAX_STEP && text.length <= MAX_STEP * 4 ? text : `${characters.slice(0, MAX_STEP - 1).join('').trimEnd()}…`;
}
