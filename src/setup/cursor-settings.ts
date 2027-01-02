// Stellwerk's entries in Cursor's hooks (hooks.json in ~/.cursor): adding them, removing exactly them, and
// showing the difference first. They run Stellwerk's forwarder (cursor/hook.ts), which reports to the hub when a
// turn begins and ends. None for the tools in between: Cursor waits for each of its hooks, which took it between
// a third and half a second in the probe, and a turn can have a hundred.
//
// SPDX-License-Identifier: Apache-2.0

import path from 'node:path';
import { forwarderCommand } from './codex-settings.ts';

type Settings = Record<string, unknown>;
interface Handler {
  command: string;
  timeout: number;
}

/** The version of the file's form; another one is not ours to change. */
const FORM = 1;
/** In seconds. The forwarder gives up after 2 s by itself. */
const TIMEOUT_S = 5;
/** A prompt, the answer's text, the end of a turn, and the end of a session. */
export const CURSOR_EVENTS = ['beforeSubmitPrompt', 'afterAgentResponse', 'stop', 'sessionEnd'] as const;
/** Stellwerk's forwarder at its place, whoever's data folder it is in. */
const FORWARDER = /[\\/]stellwerk[\\/]cursor[\\/]hook\.mjs["']?\s*$/;

export function cursorHooksFile(cursorHome: string): string {
  return path.join(cursorHome, 'hooks.json');
}

export function isStellwerkCursorHandler(value: unknown): boolean {
  const command = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).command : undefined;
  return typeof command === 'string' && FORWARDER.test(command);
}

/** The lists of handlers by event; throws for a file that has them in another form, since Cursor would not take it. */
function eventsOf(settings: Settings): Record<string, unknown[]> {
  if (settings.version !== undefined && settings.version !== FORM) throw new Error(`its version is ${JSON.stringify(settings.version)}, not ${FORM}`);
  const hooks = settings.hooks ?? {};
  if (typeof hooks !== 'object' || Array.isArray(hooks)) throw new Error('"hooks" is not an object');
  for (const [event, list] of Object.entries(hooks)) if (!Array.isArray(list)) throw new Error(`"hooks.${event}" is not a list`);
  return hooks as Record<string, unknown[]>;
}

/** The hooks without any of Stellwerk's; events left empty go as well. */
export function withoutStellwerkCursorHooks(settings: Settings): Settings {
  const kept = Object.entries(eventsOf(settings))
    .map(([event, list]) => [event, list.filter((h) => !isStellwerkCursorHandler(h)), list.length] as const)
    .filter(([, left, before]) => left.length > 0 || before === 0)
    .map(([event, left]) => [event, left] as const);
  const { hooks: _, ...rest } = structuredClone(settings);
  return kept.length === 0 ? rest : { ...structuredClone(settings), hooks: structuredClone(Object.fromEntries(kept)) };
}

/** The hooks with Stellwerk's (replacing earlier ones), everything else unchanged. */
export function withStellwerkCursorHooks(settings: Settings, script: string, node: string | null = null): Settings {
  const next = withoutStellwerkCursorHooks(settings);
  const hooks = eventsOf(next);
  const handler = (): Handler => ({ command: forwarderCommand(script, node), timeout: TIMEOUT_S });
  for (const event of CURSOR_EVENTS) hooks[event] = [...(hooks[event] ?? []), handler()];
  return { version: FORM, ...next, hooks };
}

/** Whether nothing but the form's version is left. */
export function holdsNothing(settings: Settings): boolean {
  return Object.keys(settings).every((key) => key === 'version');
}

/** The commands of Stellwerk's handlers by event; none when there are none. */
export function stellwerkCursorCommands(settings: Settings): Array<{ event: string; command: string }> {
  return Object.entries(eventsOf(settings)).flatMap(([event, list]) =>
    list.filter(isStellwerkCursorHandler).map((h) => ({ event, command: (h as Handler).command })),
  );
}
