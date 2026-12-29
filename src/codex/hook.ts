// Codex runs this for each of its hook events (set up by `stellwerk codex install`; Codex' hooks are
// commands, not HTTP). It passes the event on stdin to the hub on 127.0.0.1 with the hook token, derived from the
// token file, and prints the hub's answer, which for a permission request is the decision.
//
// Codex never waits on it longer than it must: without a hub, a token or an answer in time it ends at once,
// prints nothing and exits 0, and Codex goes on as without Stellwerk. It never prints the token.
//
// Codex runs a hook only once it was allowed there, and asks again when its command changes. So this file
// is copied to a place that stays the same from version to version (codexForwarderFile in config.ts) and
// runs there alone: it imports nothing but Node's own modules, and what it needs from config.ts and
// token.ts is repeated here (test/codex.test.ts compares them).
//
// SPDX-License-Identifier: Apache-2.0

import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** As in config.ts: the hub's address and its endpoint for Codex. */
const HOST = '127.0.0.1';
const CODEX_HOOK_PATH = '/hooks/codex';
/** As in token.ts: the secret in the token file. */
const TOKEN = /^[0-9a-f]{64}$/;
/** Larger events are not passed on (the hub takes at most 1 MB). */
const MAX_INPUT = 1024 * 1024;
/** Status events: the hub answers at once. */
export const STATUS_TIMEOUT_MS = 3000;
/** A permission request may be held for the hold time; a little more for the way back. */
export const ANSWER_MARGIN_MS = 5000;

/** Posts one event to the hub; the answer's body, or '' for anything but a 200 in time. */
export function forwardEvent(input: string, options: { port: number; token: string; timeoutMs: number }): Promise<string> {
  return new Promise((resolve) => {
    const body = Buffer.from(input, 'utf8');
    const req = http.request({
      host: HOST,
      port: options.port,
      method: 'POST',
      path: CODEX_HOOK_PATH,
      agent: false,
      timeout: options.timeoutMs,
      headers: { Authorization: `Bearer ${options.token}`, 'Content-Type': 'application/json', 'Content-Length': body.length },
    });
    const timer = setTimeout(() => req.destroy(), options.timeoutMs);
    req.on('response', (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        resolve(res.statusCode === 200 ? Buffer.concat(chunks).toString('utf8').trim() : '');
      });
      res.on('error', () => resolve(''));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => {
      clearTimeout(timer);
      resolve('');
    });
    req.end(body);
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

/** How long to wait for the hub: the hold time for a permission request, else briefly. */
export function timeoutFor(input: string, holdSeconds: number): number {
  return /"hook_event_name"\s*:\s*"PermissionRequest"/.test(input) ? holdSeconds * 1000 + ANSWER_MARGIN_MS : STATUS_TIMEOUT_MS;
}

export interface ForwarderSettings {
  token: string;
  port: number;
  holdSeconds: number;
}

/**
 * The hook token, the port and the hold time, from the files config.ts names; null without a token. Only these
 * two values of config.json count here. One the hub would not start with throws, and there is no answer.
 */
export function forwarderSettings(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): ForwarderSettings | null {
  const { config: configDir, data: dataDir } = forwarderFolders(env, home, process.platform);
  const tokenFile = path.join(dataDir, 'token');
  const configFile = path.join(configDir, 'config.json');
  if (!fs.existsSync(tokenFile)) return null;
  const token = fs.readFileSync(tokenFile, 'utf8').trim();
  if (!TOKEN.test(token)) return null;
  // As hookToken in hub.ts: the secret itself never leaves this program.
  const own = createHmac('sha256', token).update('stellwerk hook').digest('hex');
  const text = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '') : '';
  const config = (text.trim() === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
  return { token: own, port: wholeNumber(config.port, 1024, 65535, 4780), holdSeconds: wholeNumber(config.codexHoldSeconds, 10, 35, 30) };
}

function wholeNumber(value: unknown, min: number, max: number, otherwise: number): number {
  if (value === undefined) return otherwise;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error('out of range');
  return value;
}

async function readStdin(): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += (chunk as Buffer).length;
    if (size > MAX_INPUT) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8').replace(/^﻿/, '');
}

async function main(): Promise<void> {
  try {
    const input = await readStdin();
    if (input === null || input.trim() === '') return;
    const settings = forwarderSettings();
    if (!settings) return;
    const { port, token, holdSeconds } = settings;
    const answer = await forwardEvent(input, { port, token, timeoutMs: timeoutFor(input, holdSeconds) });
    if (answer) process.stdout.write(answer);
  } catch {
    // Anything wrong: no answer, and Codex goes on by itself.
  }
}

/**
 * Whether Node was started with this file (and did not only import it). Node names it by its real path, also
 * when Codex' hooks reach it through a linked folder.
 */
function startedItself(): boolean {
  const script = process.argv[1];
  const self = fileURLToPath(import.meta.url);
  return script !== undefined && (path.resolve(script) === self || fs.realpathSync(script) === self);
}

if (startedItself()) {
  void main().finally(() => process.exit(0));
}
