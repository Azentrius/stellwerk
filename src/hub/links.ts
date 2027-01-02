// What the display may open with a tap: a session in its app (the Claude desktop app, the Codex app, T3 Code),
// and a pull request, an issue or a failing monitor's page in Uptime Kuma in the default browser. The display only
// names what to open; the hub builds the link itself from what it knows, checks it against seven fixed forms and
// hands it to the system: explorer.exe on Windows, open on macOS, xdg-open on Linux, with the link as the only
// argument and no shell in between (chosen by Stefan on 2026-10-23: the display's Edge in kiosk mode cannot
// hand a link to another program). Besides schtasks for the hardware task (HardwareKeeper in hardware.ts), it
// is the one program the hub starts.
//
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import path from 'node:path';
import { HOST } from '../config.ts';
import type { Provider } from '../shared/protocol.js';

/** A session of the Claude desktop app, as its own links name it (CLAUDE_CODE_HOST_SESSION_ID). */
export const APP_SESSION = /^local_[A-Za-z0-9-]{1,64}$/;
/** A Codex chat: the hook's session_id, which is the thread's id. */
const CODEX_THREAD = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A thread or an environment of T3 Code. It has longer thread ids too (of threads an agent started); those open nothing. */
export const T3_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** An owner's or a repository's name on GitHub. */
const GITHUB_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** The only links the hub opens, whole. */
const LINKS = [
  /^claude:\/\/claude\.ai\/epitaxy\/local_[A-Za-z0-9-]{1,64}$/,
  /^codex:\/\/threads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  /^t3code:\/\/threads(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){2}$/,
  /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){2}$/,
  /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/(?:pull|issues)\/[1-9][0-9]{0,9}$/,
  /^https?:\/\/[A-Za-z0-9.-]{1,253}(?::[0-9]{1,5})?\/dashboard\/[1-9][0-9]{0,9}$/,
];

export function isOpenableLink(link: string): boolean {
  return LINKS.some((form) => form.test(link));
}

/** What is known of T3 Code on this computer (`stellwerk t3code install`): its environment, its port, and where a tap opens a thread. */
export interface T3Code {
  environment: string;
  port: number;
  open: 'app' | 'browser';
}

/** What it takes to open a session: whose it is, where it runs, and its id there. */
export interface SessionPlace {
  id: string;
  provider: Provider;
  /** Runs in Codex' command line. */
  terminal: boolean;
  appSession: string | null;
  /** Runs in T3 Code, whoever the agent is. */
  inT3: boolean;
  t3Thread: string | null;
}

/**
 * A session's place in its app: a Claude session of the desktop app by the app's own id, a chat of the
 * Codex app by its thread, a session of T3 Code by T3 Code's thread. None for Claude Code in a terminal (no app
 * id), for Codex' command line, and for Codex in T3 Code: its hooks do not tell the thread, and the Codex app
 * would be the wrong place. None for Cursor either, which registers no link of its own on Windows.
 */
export function sessionLink(session: SessionPlace, t3Code: T3Code | null = null): string | null {
  if (session.inT3) return t3Code && session.t3Thread !== null ? threadLink(t3Code, session.t3Thread) : null;
  if (session.provider === 'cursor') return null;
  if (session.provider === 'codex') return !session.terminal && CODEX_THREAD.test(session.id) ? `codex://threads/${session.id}` : null;
  return session.appSession !== null && APP_SESSION.test(session.appSession) ? `claude://claude.ai/epitaxy/${session.appSession}` : null;
}

/** A thread in T3 Code: in its desktop app, or on its page at this computer. Never with a prompt or anything else behind it. */
function threadLink({ environment, port, open }: T3Code, thread: string): string | null {
  if (!T3_ID.test(environment) || !T3_ID.test(thread) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return open === 'browser' ? `http://${HOST}:${port}/${environment}/${thread}` : `t3code://threads/${environment}/${thread}`;
}

/**
 * A monitor's page in Uptime Kuma, at the address set up (`uptimeKumaUrl`, an origin without a path: checked
 * by uptimeKumaAddress in config.ts).
 */
export function monitorLink(origin: string, id: string): string | null {
  if (!/^[1-9][0-9]{0,9}$/.test(id)) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
  return `${url.origin}/dashboard/${id}`;
}

/** A pull request on github.com. */
export function pullLink(owner: string, repo: string, number: number): string | null {
  return githubLink(owner, repo, 'pull', number);
}

/** An issue on github.com. */
export function issueLink(owner: string, repo: string, number: number): string | null {
  return githubLink(owner, repo, 'issues', number);
}

function githubLink(owner: string, repo: string, kind: 'pull' | 'issues', number: number): string | null {
  if (!GITHUB_NAME.test(owner) || !GITHUB_NAME.test(repo) || !Number.isInteger(number) || number < 1 || number > 9_999_999_999) return null;
  return `https://github.com/${owner}/${repo}/${kind}/${number}`;
}

/** What opens a link with the program registered for it, at its fixed place (never looked up in PATH); null for other systems. */
export function linkOpener(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string | null {
  if (platform === 'win32') return path.win32.join(env.SystemRoot || 'C:\\Windows', 'explorer.exe');
  if (platform === 'darwin') return '/usr/bin/open';
  return platform === 'linux' ? '/usr/bin/xdg-open' : null;
}

/**
 * Hands a link to the system, which opens it with the program registered for it (the app, the default
 * browser). Only the forms above, which no shell script could read as anything but a word (xdg-open is one);
 * anything else throws. It is not waited for: xdg-open may stay as long as the browser it started. An end with
 * an error is logged, but not explorer.exe's, which ends with 1 even when it opened the link.
 */
export function openWithSystem(
  link: string,
  log: (line: string) => void,
  { platform = process.platform, env = process.env, start = spawn }: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; start?: typeof spawn } = {},
): void {
  if (!isOpenableLink(link)) throw new Error('Not a link Stellwerk opens.');
  const program = linkOpener(platform, env);
  if (program === null) throw new Error('Links open on Windows, macOS and Linux only.');
  const child = start(program, [link], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', (err) => log(`Could not open ${link}: ${err.message}`));
  if (platform !== 'win32') {
    child.on('exit', (code) => {
      if (code) log(`Could not open ${link}: ${program} ended with ${code}.`);
    });
  }
  child.unref();
}
