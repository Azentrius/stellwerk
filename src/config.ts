// Where Stellwerk keeps its files, and its configuration (config.json).
//
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

/** The hub listens on this address only. Fixed on purpose: only the port can be configured. */
export const HOST = '127.0.0.1';
export const HOOK_PATH = '/hooks/claude-code';
/**
 * Only Claude's questions (AskUserQuestion), from a hook of their own: they may wait longer than a permission,
 * whose hook gets them too and gives them straight back. An address of its own, so the two never count as one.
 */
export const QUESTION_HOOK_PATH = `${HOOK_PATH}/question`;
/** Codex' hooks are commands; their forwarder (codex/hook.ts) posts their events here. */
export const CODEX_HOOK_PATH = '/hooks/codex';
/** Cursor's hooks are commands too; their forwarder (cursor/hook.ts) reports here when a turn begins and ends. */
export const CURSOR_HOOK_PATH = '/hooks/cursor';
/**
 * Timeout of Codex' PermissionRequest hook, in seconds. The Codex app shows its own approval card only
 * after the hook, so the hold time is kept short (`codexHoldSeconds`) and at least 10 s below this.
 */
export const CODEX_PERMISSION_TIMEOUT_S = 45;
/** Timeout of the PermissionRequest hook in Claude Code's settings, in seconds. */
export const PERMISSION_HOOK_TIMEOUT_S = 90;
/** Timeout of the hook for questions, in seconds. The app shows its own card at the same time. */
export const QUESTION_HOOK_TIMEOUT_S = 620;
/** The hold time stays at least this much shorter than the hook timeout. */
export const HOLD_MARGIN_S = 10;

export interface Paths {
  configFile: string;
  tokenFile: string;
  auditFile: string;
  rawLogFile: string;
  /** The messages of the hub started at logon, which has no window. */
  hubLogFile: string;
  /** Which LibreHardwareMonitor `hardware install` set up: {"version": "X.Y.Z"}. */
  hardwareStateFile: string;
  /** The Edge profile of the display window started at logon. */
  displayProfileDir: string;
  /** The read-only GitHub token for the list of open pull requests. */
  githubTokenFile: string;
  /** The API key of Uptime Kuma, for its monitors. */
  uptimeKumaKeyFile: string;
  /** The links of the calendars and task lists (`stellwerk calendar add`), with app passwords: secrets. */
  calendarsFile: string;
  /** Since when monitors of Uptime Kuma fail, so the display keeps that over a restart. */
  uptimeKumaStateFile: string;
  /** The last usage of the plans' limits, so the display has it again after a restart. */
  plansFile: string;
  /** The sessions on the display, so they are there again after a restart. */
  sessionsFile: string;
  /** Releases set up by `stellwerk update`, each in a folder of its own. */
  releasesDir: string;
  /** The display's start file: signs the display in at the hub; only the current user can read it. */
  displayStartFile: string;
  /**
   * LibreHardwareMonitor, set up by `stellwerk hardware install`. In Program Files, where only
   * administrators can change it: it runs with their rights.
   */
  hardwareDir: string;
  /** Codex' home: its hooks.json, and its transcripts under sessions/. */
  codexHome: string;
  /**
   * The forwarder Codex' hooks run. The same place in every version: Codex asks to allow a hook again when
   * its command changes, and until then does not run it.
   */
  codexForwarderFile: string;
  /** Cursor's folder with its hooks.json. Nothing else in it is read. */
  cursorHome: string;
  /** The forwarder Cursor's hooks run, in the same place in every version. */
  cursorForwarderFile: string;
}

/**
 * The folder for the configuration and the one for everything the hub writes, where each system keeps them:
 * Windows: %APPDATA%\stellwerk and %LOCALAPPDATA%\stellwerk; macOS: ~/Library/Application Support/stellwerk
 * for both; Linux: $XDG_CONFIG_HOME/stellwerk and $XDG_STATE_HOME/stellwerk, by default under ~/.config and
 * ~/.local/state. The system decides, not which variables happen to be set. The forwarders of Codex and
 * Cursor run alone and repeat this (codex/hook.ts, cursor/hook.ts; their tests compare them).
 */
export function stellwerkFolders(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): { config: string; data: string } {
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
  // The XDG Base Directory Specification: a relative path is invalid and ignored.
  const absolute = (value: string | undefined, otherwise: string) => (value && path.isAbsolute(value) ? value : otherwise);
  return {
    config: path.join(absolute(env.XDG_CONFIG_HOME, path.join(home, '.config')), 'stellwerk'),
    data: path.join(absolute(env.XDG_STATE_HOME, path.join(home, '.local', 'state')), 'stellwerk'),
  };
}

export function defaultPaths(env: NodeJS.ProcessEnv = process.env, home = os.homedir(), platform = process.platform): Paths {
  const { config: configDir, data: dataDir } = stellwerkFolders(env, home, platform);
  return {
    configFile: path.join(configDir, 'config.json'),
    tokenFile: path.join(dataDir, 'token'),
    auditFile: path.join(dataDir, 'audit.jsonl'),
    rawLogFile: path.join(dataDir, 'debug-raw.jsonl'),
    hubLogFile: path.join(dataDir, 'hub.log'),
    hardwareStateFile: path.join(dataDir, 'hardware.json'),
    displayProfileDir: path.join(dataDir, 'edge-display'),
    githubTokenFile: path.join(dataDir, 'github-token'),
    uptimeKumaKeyFile: path.join(dataDir, 'uptime-kuma-key'),
    calendarsFile: path.join(dataDir, 'calendars.json'),
    uptimeKumaStateFile: path.join(dataDir, 'uptime-kuma.json'),
    plansFile: path.join(dataDir, 'plans.json'),
    sessionsFile: path.join(dataDir, 'sessions.json'),
    releasesDir: path.join(dataDir, 'releases'),
    displayStartFile: path.join(dataDir, 'display.html'),
    hardwareDir: path.join(env.ProgramFiles ?? 'C:\\Program Files', 'Stellwerk', 'LibreHardwareMonitor'),
    codexHome: env.CODEX_HOME || path.join(home, '.codex'),
    // .mjs: an ES module whatever a package.json in a folder above says.
    codexForwarderFile: path.join(dataDir, 'codex', 'hook.mjs'),
    cursorHome: path.join(home, '.cursor'),
    cursorForwarderFile: path.join(dataDir, 'cursor', 'hook.mjs'),
  };
}

/** A GitHub user or organisation name. */
export const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

/**
 * Uptime Kuma's address as the hub keeps it: http or https, a host and maybe a port, nothing else (no
 * path, user, query or fragment), so the hub can ask only its /metrics. Null for anything else.
 */
export function uptimeKumaAddress(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) return null;
  return url.origin;
}

/** A time of day, hours and minutes: "07:00", "23:30". */
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The night of the configuration in minutes of the day; null without one. */
export function nightOf(config: Pick<Config, 'nightFrom' | 'nightTo'>): { from: number; to: number } | null {
  if (config.nightFrom === undefined || config.nightTo === undefined) return null;
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return { from: minutes(config.nightFrom), to: minutes(config.nightTo) };
}

const configSchema = z.strictObject({
  port: z.number().int().min(1024).max(65535).default(4780),
  holdSeconds: z
    .number()
    .int()
    .min(10)
    .max(PERMISSION_HOOK_TIMEOUT_S - HOLD_MARGIN_S)
    .default(60),
  /** How long a question of Claude can be answered on the display before only the app has it. */
  questionHoldSeconds: z.number().int().min(10).max(600).default(600),
  sound: z.boolean().default(false),
  /** The display dims after this many minutes without anything new and without an open request; 0: never. */
  quietAfterMinutes: z.number().int().min(0).max(1440).default(10),
  /** An open request reminds after this many seconds: its card pulses, with sound the tones come again; 0: never. */
  remindAfterSeconds: z.number().int().min(0).max(300).default(20),
  scale: z.number().min(0.5).max(3).default(1),
  debugRawLog: z.boolean().default(false),
  /** Whose open pull requests to show (with a token from `stellwerk github token`). */
  githubOwner: z.string().regex(GITHUB_OWNER).optional(),
  githubIntervalSeconds: z.number().int().min(60).max(3600).default(120),
  /** Also the open issues of githubOwner's repositories assigned to me (the token needs "Issues: Read"). */
  githubIssues: z.boolean().default(false),
  /** How often the calendars set up with `stellwerk calendar add` are asked. */
  calendarIntervalSeconds: z.number().int().min(60).max(3600).default(300),
  /** Uptime Kuma's address, e.g. "http://192.0.2.10:3001" (with an API key from `stellwerk kuma key`). */
  uptimeKumaUrl: z
    .string()
    .refine((value) => uptimeKumaAddress(value) === value, 'http(s)://host[:port], without a path')
    .optional(),
  uptimeKumaIntervalSeconds: z.number().int().min(30).max(3600).default(60),
  /** Show CPU, memory and graphics card from LibreHardwareMonitor (set by `stellwerk hardware install`). */
  hardwareMonitor: z.boolean().default(false),
  /**
   * How long a Codex request waits on the display before the Codex app shows its own card. Short, since
   * the app waits for it; at least 10 s below Codex' hook timeout of 45 s.
   */
  codexHoldSeconds: z
    .number()
    .int()
    .min(10)
    .max(CODEX_PERMISSION_TIMEOUT_S - HOLD_MARGIN_S)
    .default(30),
  /**
   * How a tap opens a thread of T3 Code: its environment, the port of its page, and where (its desktop app or the
   * browser). Set by `stellwerk t3code install`.
   */
  t3Code: z
    .strictObject({
      environment: z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
      port: z.number().int().min(1).max(65535),
      open: z.enum(['app', 'browser']).default('app'),
    })
    .optional(),
  /** Context windows by model id, for models Stellwerk does not know (e.g. "claude-sonnet-5-5": 1000000). */
  contextWindows: z.record(z.string().min(1).max(200), z.number().int().min(1000).max(100_000_000)).default({}),
  /**
   * The night, as hours and minutes of the display's clock ("23:00" to "07:00", also over midnight): the
   * display then rests after a minute and goes darker than by day. Both or neither.
   */
  nightFrom: z.string().regex(CLOCK_TIME).optional(),
  nightTo: z.string().regex(CLOCK_TIME).optional(),
  /** The tones at night, with sound on: as by day ("on"), at a quarter of their loudness ("quiet") or none ("off"). */
  nightSound: z.enum(['on', 'quiet', 'off']).default('quiet'),
}).refine((config) => (config.nightFrom === undefined) === (config.nightTo === undefined), {
  message: 'nightFrom and nightTo go together: set both or neither.',
});

export type Config = z.infer<typeof configSchema>;

/** Sets one value in config.json and keeps the others; the result must still be a valid configuration. */
export function setConfigValue(file: string, key: keyof Config, value: unknown): void {
  const raw = fs.existsSync(file) ? readJsonFile(file) : {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${file} does not hold a JSON object.`);
  const next = { ...(raw as Record<string, unknown>), [key]: value };
  const parsed = configSchema.safeParse(next);
  if (!parsed.success) throw new Error(`${file}:\n${z.prettifyError(parsed.error)}`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
}

/** Reads a JSON file, tolerating the byte order mark that Windows editors like to add. */
export function readJsonFile(file: string): unknown {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  try {
    return text.trim() === '' ? {} : JSON.parse(text);
  } catch (err) {
    throw new Error(`${file} is not valid JSON: ${(err as Error).message}`);
  }
}

/** The configuration; a missing file means all defaults. */
export function loadConfig(file: string): Config {
  const raw = fs.existsSync(file) ? readJsonFile(file) : {};
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${file}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

/** Deletes the raw hook log (it holds prompts and code); false when there is none. */
export function deleteRawLog(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file);
  return true;
}
