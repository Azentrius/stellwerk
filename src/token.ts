// The secrets Stellwerk keeps: the token Claude Code sends with every hook request, the display's start
// file with the key that signs the display in, and (optionally) a read-only GitHub token for the list of
// open pull requests, an API key of Uptime Kuma for its monitors, and the links of calendars and task
// lists (with an app password for a Nextcloud list). All live in files only the current user can read,
// and none is ever logged.
//
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { calendarSource, type CalendarSource } from './hub/calendar.ts';
import { FILE_MODE, ensurePrivateFolder, makeFilePrivate } from './private-files.ts';

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
/**
 * Only fine-grained personal access tokens: they can be limited to one owner and to reading pull requests
 * and Actions. Classic tokens (ghp_…) carry far more rights and are refused.
 */
const GITHUB_TOKEN_PATTERN = /^github_pat_[A-Za-z0-9_]{22,255}$/;
/** Uptime Kuma's API keys: "uk", the key's number, "_" and 40 random characters (2.x). */
const UPTIME_KUMA_KEY_PATTERN = /^uk\d{1,9}_[A-Za-z0-9_-]{20,128}$/;

export function readToken(file: string): string | null {
  if (!fs.existsSync(file)) return null;
  const token = fs.readFileSync(file, 'utf8').trim();
  if (!TOKEN_PATTERN.test(token)) {
    throw new Error(`${file} does not hold a valid token. Delete it and start Stellwerk again.`);
  }
  return token;
}

/** Returns the hook token, creating it on first use. */
export function ensureToken(file: string): { token: string; created: boolean } {
  const existing = readToken(file);
  if (existing) return { token: existing, created: false };
  const token = randomBytes(32).toString('hex');
  try {
    writeSecret(file, token, { onlyIfNew: true });
  } catch (err) {
    // Another process created it in the meantime.
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return { token: readToken(file)!, created: false };
    throw err;
  }
  return { token, created: true };
}

export function isGitHubToken(value: string): boolean {
  return GITHUB_TOKEN_PATTERN.test(value);
}

export function readGitHubToken(file: string): string | null {
  if (!fs.existsSync(file)) return null;
  const token = fs.readFileSync(file, 'utf8').trim();
  if (!isGitHubToken(token)) throw new Error(`${file} does not hold a fine-grained GitHub token. Run "stellwerk github token" again.`);
  return token;
}

export function saveGitHubToken(file: string, token: string): void {
  if (!isGitHubToken(token)) {
    throw new Error('That is not a fine-grained GitHub token (it starts with "github_pat_"). Classic tokens are not accepted.');
  }
  writeSecret(file, token, { onlyIfNew: false });
}

/**
 * The display's start file holds a key that signs a display in, so it is kept like a token: readable by the
 * current user only. Written only when missing or different, so its permissions are set again only then.
 */
export function writeDisplayStart(file: string, page: string): boolean {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === `${page}\n`) return false;
  writeSecret(file, page, { onlyIfNew: false });
  return true;
}

/** Deletes the GitHub token. Returns false if there was none. */
export function removeGitHubToken(file: string): boolean {
  return removeSecret(file);
}

export function isUptimeKumaKey(value: string): boolean {
  return UPTIME_KUMA_KEY_PATTERN.test(value);
}

export function readUptimeKumaKey(file: string): string | null {
  if (!fs.existsSync(file)) return null;
  const key = fs.readFileSync(file, 'utf8').trim();
  if (!isUptimeKumaKey(key)) throw new Error(`${file} does not hold an API key of Uptime Kuma. Run "stellwerk kuma key" again.`);
  return key;
}

export function saveUptimeKumaKey(file: string, key: string): void {
  if (!isUptimeKumaKey(key)) throw new Error('That is not an API key of Uptime Kuma (it starts with "uk" and a number).');
  writeSecret(file, key, { onlyIfNew: false });
}

/** Deletes the API key of Uptime Kuma. Returns false if there was none. */
export function removeUptimeKumaKey(file: string): boolean {
  return removeSecret(file);
}

const calendarSources = z.array(calendarSource).max(20);

/** The calendars and task lists set up, in their order; none without the file. */
export function readCalendarSources(file: string): CalendarSource[] {
  if (!fs.existsSync(file)) return [];
  const parsed = calendarSources.safeParse(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '') || '[]'));
  if (!parsed.success) throw new Error(`${file} does not hold Stellwerk's calendars. Remove it and add them again with "stellwerk calendar add".`);
  const names = parsed.data.map((source) => source.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new Error(`${file} names a calendar twice.`);
  return parsed.data;
}

/** Keeps a calendar, in place of one of the same name (any case), or after the others. */
export function saveCalendarSource(file: string, source: CalendarSource): void {
  const sources = readCalendarSources(file);
  const at = sources.findIndex((s) => s.name.toLowerCase() === source.name.toLowerCase());
  if (at >= 0) sources[at] = source;
  else sources.push(source);
  writeSecret(file, JSON.stringify(calendarSources.parse(sources)), { onlyIfNew: false });
}

/** Forgets a calendar by its name (any case); the file goes with the last one. False when there is none. */
export function removeCalendarSource(file: string, name: string): boolean {
  const sources = readCalendarSources(file);
  const rest = sources.filter((s) => s.name.toLowerCase() !== name.toLowerCase());
  if (rest.length === sources.length) return false;
  if (rest.length === 0) removeSecret(file);
  else writeSecret(file, JSON.stringify(rest), { onlyIfNew: false });
  return true;
}

function removeSecret(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file);
  return true;
}

/**
 * Writes a secret so that it is never readable by others: the file is created empty, restricted to the
 * current user, and only then filled.
 */
function writeSecret(file: string, value: string, { onlyIfNew }: { onlyIfNew: boolean }): void {
  ensurePrivateFolder(path.dirname(file));
  const created = !fs.existsSync(file);
  if (created || onlyIfNew) fs.writeFileSync(file, '', { flag: 'wx', mode: FILE_MODE });
  try {
    restrictToCurrentUser(file);
  } catch (err) {
    if (created) fs.rmSync(file, { force: true });
    throw new Error(`Could not restrict access to ${file}: ${(err as Error).message}`);
  }
  fs.writeFileSync(file, `${value}\n`);
}

/**
 * On Windows the file would inherit the folder's permissions (SYSTEM and Administrators as well), so they
 * are replaced by a single entry for the current user. Fixed program and arguments, no shell. Elsewhere it
 * gets mode 600, also when it was there before with more.
 */
function restrictToCurrentUser(file: string): void {
  if (process.platform !== 'win32') {
    makeFilePrivate(file);
    return;
  }
  const name = os.userInfo().username;
  const account = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${name}` : name;
  execFileSync('icacls', [file, '/inheritance:r', '/grant:r', `${account}:F`], {
    stdio: 'ignore',
    windowsHide: true,
  });
}
