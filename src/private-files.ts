// On macOS and Linux: Stellwerk's folders and files are the user's alone (folders 700, files 600), also those
// that were there before with more. The hub sees to it before it reads anything and does not start when it
// cannot: other users of the same computer reach its port, so only the secrets in these files keep them out.
// On Windows the folders under AppData already belong to the user, and secrets get an entry of their own
// (restrictToCurrentUser in token.ts): nothing happens here.
//
// SPDX-License-Identifier: Apache-2.0

import fs from 'node:fs';
import path from 'node:path';
import type { Paths } from './config.ts';

export const FOLDER_MODE = 0o700;
export const FILE_MODE = 0o600;
/** Any right of the group or of everyone else. */
const OTHERS = 0o077;

/** Makes a folder with those above it, or takes away what others may do with it. True when they could. */
export function ensurePrivateFolder(dir: string): boolean {
  fs.mkdirSync(dir, { recursive: true, mode: FOLDER_MODE });
  if (process.platform === 'win32') return false;
  // The folder may be a link (another disk, a repository of settings): what counts is where it leads.
  return takeFromOthers(dir, fs.statSync(dir), FOLDER_MODE);
}

/** The same for a file that is there. A link is refused: it could lead to a file of someone else's choice. */
export function makeFilePrivate(file: string): boolean {
  if (process.platform === 'win32') return false;
  const stat = fs.lstatSync(file);
  if (!stat.isFile()) throw new Error(`${file} is not a file of its own${stat.isSymbolicLink() ? ', but a link' : ''}.`);
  return takeFromOthers(file, stat, FILE_MODE);
}

/** All of Stellwerk's folders and files; returns those other users could open until now. */
export function protectFiles(paths: Paths): string[] {
  if (process.platform === 'win32') return [];
  const open: string[] = [];
  const configDir = path.dirname(paths.configFile);
  const dataDir = path.dirname(paths.tokenFile);
  // First the folders: from then on nobody else can put anything in the place of a file.
  if (ensurePrivateFolder(dataDir)) open.push(dataDir);
  if (configDir !== dataDir && fs.existsSync(configDir) && ensurePrivateFolder(configDir)) open.push(configDir);
  const files = [
    paths.configFile, paths.tokenFile, paths.githubTokenFile, paths.uptimeKumaKeyFile, paths.calendarsFile, paths.displayStartFile,
    paths.auditFile, paths.rawLogFile, paths.hubLogFile, `${paths.hubLogFile}.1`, paths.sessionsFile, paths.plansFile,
    paths.uptimeKumaStateFile, paths.hardwareStateFile,
  ];
  for (const file of files) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    // The configuration may be a link into a repository of settings; it holds no secret.
    if (!stat || (file === paths.configFile && stat.isSymbolicLink())) continue;
    if (makeFilePrivate(file)) open.push(file);
  }
  return open;
}

function takeFromOthers(target: string, stat: fs.Stats, mode: number): boolean {
  if (stat.uid !== process.getuid?.()) throw new Error(`${target} belongs to another user.`);
  if ((stat.mode & OTHERS) === 0) return false;
  fs.chmodSync(target, mode);
  if ((fs.statSync(target).mode & OTHERS) !== 0) throw new Error(`Other users can still open ${target}: its disk does not keep permissions.`);
  return true;
}
