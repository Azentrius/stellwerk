// Stellwerk's entries in Claude Code's settings (settings.json in ~/.claude): adding them,
// removing exactly them, and showing the difference first.
//
// SPDX-License-Identifier: Apache-2.0

import os from 'node:os';
import path from 'node:path';
import { HOOK_PATH, HOST, PERMISSION_HOOK_TIMEOUT_S, QUESTION_HOOK_PATH, QUESTION_HOOK_TIMEOUT_S } from '../config.ts';
import { QUESTION_TOOL } from '../hub/questions.ts';

/**
 * The user environment variable that gave Claude Code the token before 0.17.0. Every program the user started
 * had it, so it is no longer set; `hooks install` and `hooks uninstall` remove it.
 */
export const TOKEN_ENV = 'STELLWERK_TOKEN';
export const DEFAULT_SETTINGS_FILE = path.join(os.homedir(), '.claude', 'settings.json');

/** Matches Stellwerk's hook URL on any port, so a changed port is still found when uninstalling. */
const STELLWERK_URL = new RegExp(`^http://${HOST.replaceAll('.', '\\.')}:\\d+(?:${HOOK_PATH}|${QUESTION_HOOK_PATH})$`);

/** Status hooks answer at once; short timeouts keep a hung hub from slowing Claude Code down. */
const STATUS_TIMEOUT_S = 3;
/** SessionEnd hooks share a budget of 1.5 s. */
const SESSION_END_TIMEOUT_S = 1;

type Settings = Record<string, unknown>;
type HookGroup = { matcher?: string; hooks?: unknown[] } & Record<string, unknown>;

export function hookUrl(port: number): string {
  return `http://${HOST}:${port}${HOOK_PATH}`;
}

export function questionHookUrl(port: number): string {
  return `http://${HOST}:${port}${QUESTION_HOOK_PATH}`;
}

/**
 * The desktop app gives each of its sessions its own id in this variable (`local_…`); a hook sends it along,
 * so a tap on the display can open the session in the app. Outside the app it is not set and stays empty.
 */
export const APP_SESSION_ENV = 'CLAUDE_CODE_HOST_SESSION_ID';
/** T3 Code gives each Claude session it starts the id of its thread in this one (a UUID); elsewhere it stays empty. */
export const T3_THREAD_ENV = 'T3CODE_THREAD_ID';
/** What started Claude Code: T3 Code says "t3-code" here, which a terminal inside T3 Code does not. */
export const ENTRYPOINT_ENV = 'CLAUDE_CODE_ENTRYPOINT';

/**
 * `token` is the hooks' own (hookToken in hub.ts) and stands in the header as it is: Claude Code needs no
 * environment variable for it, on no system, and it is good only for reporting events.
 */
function handler(port: number, token: string, timeout: number, url = hookUrl(port)) {
  return {
    type: 'http',
    url,
    timeout,
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Stellwerk-App-Session': `$${APP_SESSION_ENV}`,
      'X-Stellwerk-T3-Thread': `$${T3_THREAD_ENV}`,
      'X-Stellwerk-Entrypoint': `$${ENTRYPOINT_ENV}`,
    },
    allowedEnvVars: [APP_SESSION_ENV, T3_THREAD_ENV, ENTRYPOINT_ENV],
  };
}

/**
 * The hooks, by event. There is no SessionStart hook: that event takes no HTTP hooks, and a session
 * appears with its first event instead. PostToolUse and PostToolUseFailure tell the display that a
 * request was allowed in the app; StopFailure that a turn ended at an error and Interrupt that it was stopped (Claude
 * Code 2.1.335 and later), after which no Stop comes; PermissionDenied what auto mode turned down by itself. Notification takes every type
 * and Elicitation (an MCP server asking the user during its tool call) is answered at once and empty, so
 * the app shows its own dialog: the hub notes in its log what it does not show, to find prompts that never
 * reach the display. PreCompact and PostCompact tell that the context is compacted. PreCompact is one of the
 * hooks whose answer counts (it could stop the compaction, or tell it what to keep): the hub's is always empty.
 *
 * PermissionRequest has a second group only for questions (AskUserQuestion), at an address of its own and with
 * a longer timeout. The first group gets them as well and gives them back at once; the answer of the second
 * counts. So nothing about permissions depends on it.
 */
export function stellwerkHooks(port: number, token: string): Record<string, HookGroup[]> {
  const status = () => [{ hooks: [handler(port, token, STATUS_TIMEOUT_S)] }];
  return {
    UserPromptSubmit: status(),
    PermissionRequest: [
      { hooks: [handler(port, token, PERMISSION_HOOK_TIMEOUT_S)] },
      { matcher: QUESTION_TOOL, hooks: [handler(port, token, QUESTION_HOOK_TIMEOUT_S, questionHookUrl(port))] },
    ],
    Notification: status(),
    Elicitation: status(),
    PostToolUse: status(),
    PostToolUseFailure: status(),
    Stop: status(),
    StopFailure: status(),
    Interrupt: status(),
    PermissionDenied: status(),
    PreCompact: status(),
    PostCompact: status(),
    SubagentStart: status(),
    SubagentStop: status(),
    SessionEnd: [{ hooks: [handler(port, token, SESSION_END_TIMEOUT_S)] }],
  };
}

export function isStellwerkHandler(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const url = (value as Record<string, unknown>).url;
  return typeof url === 'string' && STELLWERK_URL.test(url);
}

/** The settings without any of Stellwerk's handlers; groups and events left empty go as well. */
export function withoutStellwerkHooks(settings: Settings): Settings {
  const next = structuredClone(settings);
  const hooks = next.hooks;
  if (typeof hooks !== 'object' || hooks === null || Array.isArray(hooks)) return next;
  const events = hooks as Record<string, unknown>;
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups)) continue;
    const kept = (groups as HookGroup[])
      .map((group) =>
        Array.isArray(group?.hooks) && group.hooks.some(isStellwerkHandler)
          ? { ...group, hooks: group.hooks.filter((h) => !isStellwerkHandler(h)) }
          : group,
      )
      .filter((group) => !Array.isArray(group?.hooks) || group.hooks.length > 0);
    if (kept.length > 0) events[event] = kept;
    else delete events[event];
  }
  if (Object.keys(events).length === 0) delete next.hooks;
  return next;
}

/** The settings with Stellwerk's hooks (replacing earlier ones), everything else unchanged. */
export function withStellwerkHooks(settings: Settings, port: number, token: string): Settings {
  const next = withoutStellwerkHooks(settings);
  const hooks = (typeof next.hooks === 'object' && next.hooks !== null ? next.hooks : {}) as Record<string, unknown>;
  for (const [event, groups] of Object.entries(stellwerkHooks(port, token))) {
    const existing = Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : [];
    hooks[event] = [...existing, ...groups];
  }
  next.hooks = hooks;
  return next;
}

/**
 * Whether Claude Code's Bash sandbox is on without the hub's address on its list. By its documentation HTTP
 * hooks need their host there then (macOS, Linux and WSL; Windows has no such sandbox).
 */
export function sandboxWithoutHub(settings: Settings): boolean {
  const sandbox = settings.sandbox as { enabled?: unknown; network?: { allowedDomains?: unknown } | null } | null | undefined;
  if (typeof sandbox !== 'object' || sandbox === null || sandbox.enabled !== true) return false;
  const allowed = sandbox.network?.allowedDomains;
  return !(Array.isArray(allowed) && allowed.includes(HOST));
}

export function formatSettings(settings: Settings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/** A line for the screen: the hooks' token is not shown. */
export function hideToken(line: string): string {
  return line.replace(/\bBearer [0-9a-f]{64}\b/g, 'Bearer (hidden)');
}

/** A line diff (longest common subsequence), each line prefixed with "  ", "- " or "+ ". */
export function lineDiff(before: string, after: string): string[] {
  const a = before === '' ? [] : before.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const b = after === '' ? [] : after.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      out.push(`- ${a[i++]}`);
    } else {
      out.push(`+ ${b[j++]}`);
    }
  }
  while (i < a.length) out.push(`- ${a[i++]}`);
  while (j < b.length) out.push(`+ ${b[j++]}`);
  return out;
}
