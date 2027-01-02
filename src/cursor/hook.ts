// Cursor (on the desktop also called Grok Build) runs this for the few of its hook events Stellwerk takes (set
// up by `stellwerk cursor install`). It reports that a turn began or ended to the hub on 127.0.0.1, with the
// hook token derived from the token file.
//
// Cursor hands its hooks far more than that takes: the user's e-mail address, prompts, commands and their
// output. So only the fields named below leave this program. It decides nothing: it never prints anything and
// always exits 0. Cursor waits for its hooks, so without a hub, a token or an answer in time it ends at once.
//
// Like Codex' forwarder (codex/hook.ts) it is copied to a place that stays the same from version to version and
// runs there alone: it imports nothing but Node's own modules, and what it needs from config.ts and token.ts
// is repeated here (test/cursor.test.ts compares them).
//
// SPDX-License-Identifier: Apache-2.0

import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** As in config.ts: the hub's address and its endpoint for Cursor. */
const HOST = '127.0.0.1';
const CURSOR_HOOK_PATH = '/hooks/cursor';
/** As in token.ts: the secret in the token file. */
const TOKEN = /^[0-9a-f]{64}$/;
/** Larger events are not read to their end. */
const MAX_INPUT = 4 * 1024 * 1024;
/** The hub answers at once; Cursor waits no longer than this for one that does not. */
export const REPORT_TIMEOUT_MS = 2000;
/** Of an answer only its end is passed on: the display shows its last words. */
export const ANSWER_TAIL = 4000;

/** What leaves this program, by event; any other event is not passed on. */
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  beforeSubmitPrompt: [],
  afterAgentResponse: ['text'],
  stop: ['status'],
  sessionEnd: [],
};

/** The report for the hub: the event, its session, folder and model, and what FIELDS names. Null: nothing to report. */
export function reportOf(input: string, env: NodeJS.ProcessEnv = process.env): string | null {
  // Grok's command line reads Cursor's hooks as well. Its sessions are not Cursor's.
  if (env.GROK_SESSION_ID) return null;
  const event = JSON.parse(input) as Record<string, unknown> | null;
  if (typeof event !== 'object' || event === null) return null;
  const name = event.hook_event_name;
  if (typeof name !== 'string' || !Object.hasOwn(FIELDS, name)) return null;
  const report: Record<string, unknown> = { hook_event_name: name };
  const take = (key: string, value: unknown, max: number) => {
    if (typeof value === 'string' && value !== '' && value.length <= max) report[key] = value;
  };
  take('session_id', event.session_id ?? event.conversation_id, 200);
  take('model', event.model, 200);
  const roots = event.workspace_roots;
  take('folder', Array.isArray(roots) ? roots[0] : undefined, 4096);
  for (const field of FIELDS[name]!) {
    const value = event[field];
    take(field, typeof value === 'string' ? value.slice(-ANSWER_TAIL) : undefined, ANSWER_TAIL);
  }
  return report.session_id === undefined ? null : JSON.stringify(report);
}

/** Posts one report to the hub. Resolves when it is through or given up; what the hub answers does not matter. */
export function report(body: string, options: { port: number; token: string; timeoutMs: number }): Promise<void> {
  return new Promise((resolve) => {
    const data = Buffer.from(body, 'utf8');
    const req = http.request({
      host: HOST,
      port: options.port,
      method: 'POST',
      path: CURSOR_HOOK_PATH,
      agent: false,
      headers: { Authorization: `Bearer ${options.token}`, 'Content-Type': 'application/json', 'Content-Length': data.length },
    });
    const timer = setTimeout(() => req.destroy(), options.timeoutMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    req.on('response', (res) => res.resume().on('close', done));
    req.on('error', done);
    req.on('close', done);
    req.end(data);
  });
}

/** As stellwerkFolders in config.ts: where each system keeps the configuration and what the hub writes. */
export function forwarderFolders(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): { config: string; data: string } {
  if (platform === 'win32') {
    return {
      config: path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'stellwerk'),
      data: path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'stellwerk'),
    };
  }
  if (platform === 'darwin') {
    const both = path.join(home, 'Library', 'Application Support', 'stellwerk');
    return { config: both, data: both };
  }
  const absolute = (value: string | undefined, otherwise: string) => (value && path.isAbsolute(value) ? value : otherwise);
  return {
    config: path.join(absolute(env.XDG_CONFIG_HOME, path.join(home, '.config')), 'stellwerk'),
    data: path.join(absolute(env.XDG_STATE_HOME, path.join(home, '.local', 'state')), 'stellwerk'),
  };
}

/**
 * The hook token and the port, from the files config.ts names; null without a token. A port the hub would not
 * start with throws, and nothing is reported.
 */
export function forwarderSettings(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): { token: string; port: number } | null {
  const { config: configDir, data: dataDir } = forwarderFolders(env, home, process.platform);
  const tokenFile = path.join(dataDir, 'token');
  const configFile = path.join(configDir, 'config.json');
  if (!fs.existsSync(tokenFile)) return null;
  const token = fs.readFileSync(tokenFile, 'utf8').trim();
  if (!TOKEN.test(token)) return null;
  // As hookToken in hub.ts: the secret itself never leaves this program.
  const own = createHmac('sha256', token).update('stellwerk hook').digest('hex');
  const text = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '') : '';
  const { port = 4780 } = (text.trim() === '' ? {} : JSON.parse(text)) as { port?: unknown };
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('out of range');
  return { token: own, port };
}

async function readStdin(): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += (chunk as Buffer).length;
    if (size > MAX_INPUT) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '');
}

async function main(): Promise<void> {
  try {
    const input = await readStdin();
    if (input === null || input.trim() === '') return;
    const body = reportOf(input);
    const settings = body === null ? null : forwarderSettings();
    if (body !== null && settings) await report(body, { ...settings, timeoutMs: REPORT_TIMEOUT_MS });
  } catch {
    // Anything wrong: no report, and Cursor goes on by itself.
  }
}

/** Whether Node was started with this file (and did not only import it), also through a linked folder. */
function startedItself(): boolean {
  const script = process.argv[1];
  const self = fileURLToPath(import.meta.url);
  return script !== undefined && (path.resolve(script) === self || fs.realpathSync(script) === self);
}

if (startedItself()) {
  void main().finally(() => process.exit(0));
}
