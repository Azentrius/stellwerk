// Stellwerk's entries in Codex' hooks (%USERPROFILE%\.codex\hooks.json): adding them, removing exactly
// them, and showing the difference first. Codex' hooks are commands, so each runs Stellwerk's forwarder
// (codex/hook.ts), which passes the event to the hub. Codex runs new or changed hooks only after they were
// allowed there, and says nothing about those it leaves out. So the forwarder lies in the same place in
// every version, and hooks that are right already are left exactly as they are.
//
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CODEX_PERMISSION_TIMEOUT_S } from '../config.ts';

type Settings = Record<string, unknown>;
type HookGroup = { matcher?: string; hooks?: unknown[] } & Record<string, unknown>;

export const CODEX_HOOKS_FILE = 'hooks.json';
/** Status events: the forwarder gives up after 3 s, Codex after this. */
const STATUS_TIMEOUT_S = 5;
/** SessionEnd and Interrupt allow at most 3 s. */
const END_TIMEOUT_S = 3;

/** Stellwerk's forwarder: at its place, or in the folder of a version before 0.13.1, wherever that was. */
const FORWARDER = /[\\/](?:stellwerk[\\/]codex[\\/]hook\.mjs|dist[\\/]codex[\\/]hook\.js)"?\s*$/;

export function codexHooksFile(codexHome: string): string {
  return path.join(codexHome, CODEX_HOOKS_FILE);
}

/**
 * The command Codex runs: node from the PATH (as the Codex app finds it) and the forwarder, quoted only if
 * its path has a space, which works in cmd and PowerShell alike.
 */
export function forwarderCommand(script: string): string {
  return `node ${/\s/.test(script) ? `"${script}"` : script}`;
}

function handler(script: string, timeout: number) {
  return { type: 'command', command: forwarderCommand(script), timeout };
}

/** The hooks, by event. No PreToolUse: the hub needs only what was asked and what ran. */
export function stellwerkCodexHooks(script: string): Record<string, HookGroup[]> {
  const status = () => [{ hooks: [handler(script, STATUS_TIMEOUT_S)] }];
  return {
    SessionStart: status(),
    UserPromptSubmit: status(),
    PermissionRequest: [{ hooks: [handler(script, CODEX_PERMISSION_TIMEOUT_S)] }],
    PostToolUse: status(),
    Stop: status(),
    Interrupt: [{ hooks: [handler(script, END_TIMEOUT_S)] }],
    SubagentStart: status(),
    SubagentStop: status(),
    SessionEnd: [{ hooks: [handler(script, END_TIMEOUT_S)] }],
  };
}

export function isStellwerkCodexHandler(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const { type, command } = value as Record<string, unknown>;
  return type === 'command' && typeof command === 'string' && FORWARDER.test(command);
}

/** The hooks without any of Stellwerk's handlers; groups and events left empty go as well. */
export function withoutStellwerkCodexHooks(settings: Settings): Settings {
  const next = structuredClone(settings);
  const hooks = next.hooks;
  if (typeof hooks !== 'object' || hooks === null || Array.isArray(hooks)) return next;
  const events = hooks as Record<string, unknown>;
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups)) continue;
    const kept = (groups as HookGroup[])
      .map((group) =>
        Array.isArray(group?.hooks) && group.hooks.some(isStellwerkCodexHandler)
          ? { ...group, hooks: group.hooks.filter((h) => !isStellwerkCodexHandler(h)) }
          : group,
      )
      .filter((group) => !Array.isArray(group?.hooks) || group.hooks.length > 0);
    if (kept.length > 0) events[event] = kept;
    else delete events[event];
  }
  if (Object.keys(events).length === 0) delete next.hooks;
  return next;
}

/** Whether Stellwerk's hooks in there are exactly those `script` needs, none missing and none besides. */
function hasStellwerkCodexHooks(settings: Settings, script: string): boolean {
  const hooks = settings.hooks;
  if (typeof hooks !== 'object' || hooks === null || Array.isArray(hooks)) return false;
  const wanted = stellwerkCodexHooks(script);
  const own = Object.entries(hooks as Record<string, unknown>)
    .map(([event, groups]) => [event, (Array.isArray(groups) ? (groups as HookGroup[]) : []).filter((g) => Array.isArray(g?.hooks) && g.hooks.some(isStellwerkCodexHandler))] as const)
    .filter(([, groups]) => groups.length > 0);
  return own.length === Object.keys(wanted).length && own.every(([event, groups]) => isDeepStrictEqual(groups, wanted[event]));
}

/**
 * The hooks with Stellwerk's (replacing earlier ones), everything else unchanged. Those that are right
 * already keep their place: Codex remembers what was allowed by the place in the list too.
 */
export function withStellwerkCodexHooks(settings: Settings, script: string): Settings {
  if (hasStellwerkCodexHooks(settings, script)) return structuredClone(settings);
  const next = withoutStellwerkCodexHooks(settings);
  const hooks = (typeof next.hooks === 'object' && next.hooks !== null ? next.hooks : {}) as Record<string, unknown>;
  for (const [event, groups] of Object.entries(stellwerkCodexHooks(script))) {
    const existing = Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : [];
    hooks[event] = [...existing, ...groups];
  }
  next.hooks = hooks;
  return next;
}

/** The commands of Stellwerk's handlers in Codex' hooks; none when there are none. */
export function stellwerkCodexCommands(settings: Settings): string[] {
  const hooks = settings.hooks;
  if (typeof hooks !== 'object' || hooks === null || Array.isArray(hooks)) return [];
  return Object.values(hooks as Record<string, unknown>)
    .flatMap((groups) => (Array.isArray(groups) ? (groups as HookGroup[]) : []))
    .flatMap((group) => (Array.isArray(group?.hooks) ? group.hooks : []))
    .filter(isStellwerkCodexHandler)
    .map((handler) => (handler as { command: string }).command);
}

/** The forwarder at its place: the one of `source`, another one, or none. */
export function forwarderState(file: string, source: string): 'same' | 'other' | 'missing' {
  if (!fs.existsSync(file)) return 'missing';
  return fs.readFileSync(file).equals(fs.readFileSync(source)) ? 'same' : 'other';
}

/** Copies the forwarder to its place, whole or not at all: Codex may run it at any moment. */
export function writeForwarder(file: string, source: string): void {
  const fresh = `${file}.new`;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(fresh, fs.readFileSync(source));
    fs.renameSync(fresh, file);
  } catch (err) {
    fs.rmSync(fresh, { force: true });
    throw err;
  }
}

/** Removes the forwarder, and its folder when nothing else is in it. False when there was none. */
export function removeForwarder(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file);
  const dir = path.dirname(file);
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  return true;
}
