// macOS and Linux: Stellwerk's folders and files are the user's alone; see also test/serve-cli.test.ts.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { defaultPaths, setConfigValue } from '../src/config.ts';
import { ensurePrivateFolder, makeFilePrivate, protectFiles } from '../src/private-files.ts';
import { ensureToken, saveUptimeKumaKey } from '../src/token.ts';

const windows = process.platform === 'win32';
const posix = windows ? { skip: 'Windows keeps permissions in another way' } : {};
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-private-')));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const mode = (file: string) => (fs.statSync(file).mode & 0o777).toString(8);
const KEY = `uk1_${'a'.repeat(40)}`;

test('a folder is made for the user alone, with those above it', () => {
  const dir = path.join(root, 'new', 'state', 'stellwerk');
  assert.equal(ensurePrivateFolder(dir), false, 'nobody else could open it');
  assert.ok(fs.statSync(dir).isDirectory());
  if (!windows) assert.deepEqual([dir, path.dirname(dir)].map(mode), ['700', '700']);
});

test('a folder and a file that were open are closed, and only that is reported', posix, () => {
  const dir = path.join(root, 'open');
  fs.mkdirSync(dir);
  fs.chmodSync(dir, 0o755);
  assert.equal(ensurePrivateFolder(dir), true);
  assert.equal(mode(dir), '700');
  assert.equal(ensurePrivateFolder(dir), false);
  const file = path.join(dir, 'audit.jsonl');
  fs.writeFileSync(file, '');
  fs.chmodSync(file, 0o640);
  assert.equal(makeFilePrivate(file), true);
  assert.equal(mode(file), '600');
  assert.equal(makeFilePrivate(file), false);
  // Stricter than needed is left alone.
  fs.chmodSync(file, 0o400);
  assert.equal(makeFilePrivate(file), false);
  assert.equal(mode(file), '400');
});

test("another user's file or folder is refused, not taken as one's own", process.getuid?.() === 0 ? { skip: 'runs as root' } : posix, () => {
  assert.throws(() => ensurePrivateFolder('/usr'), /belongs to another user/);
  assert.throws(() => makeFilePrivate('/etc/passwd'), /belongs to another user/);
});

test('a link or a folder in the place of a file is refused; a linked folder counts by where it leads', posix, () => {
  const dir = path.join(root, 'links');
  const real = path.join(dir, 'real');
  fs.mkdirSync(real, { recursive: true });
  fs.chmodSync(real, 0o755);
  fs.writeFileSync(path.join(real, 'secret'), '');
  fs.symlinkSync(path.join(real, 'secret'), path.join(dir, 'token'));
  assert.throws(() => makeFilePrivate(path.join(dir, 'token')), /not a file of its own, but a link/);
  assert.throws(() => makeFilePrivate(real), /not a file of its own\./);
  fs.symlinkSync(real, path.join(dir, 'folder'));
  assert.equal(ensurePrivateFolder(path.join(dir, 'folder')), true);
  assert.equal(mode(real), '700');
});

test('secrets are closed before they are written, also in a file that was open', posix, () => {
  const file = path.join(root, 'secrets', 'uptime-kuma-key');
  fs.mkdirSync(path.dirname(file));
  fs.chmodSync(path.dirname(file), 0o755);
  fs.writeFileSync(file, '');
  fs.chmodSync(file, 0o644);
  saveUptimeKumaKey(file, KEY);
  assert.deepEqual([mode(path.dirname(file)), mode(file)], ['700', '600']);
  const token = path.join(root, 'secrets', 'sub', 'token');
  ensureToken(token);
  assert.deepEqual([mode(path.dirname(token)), mode(token)], ['700', '600']);
});

test('the configuration: written for the user alone; a linked one stays as it is', posix, () => {
  const home = path.join(root, 'linked-config');
  const paths = defaultPaths({}, home, 'linux');
  setConfigValue(paths.configFile, 'sound', true);
  assert.deepEqual([mode(path.dirname(paths.configFile)), mode(paths.configFile)], ['700', '600']);
  const kept = path.join(root, 'settings-repository.json');
  fs.renameSync(paths.configFile, kept);
  fs.chmodSync(kept, 0o644);
  fs.symlinkSync(kept, paths.configFile);
  assert.deepEqual(protectFiles(paths), []);
  assert.equal(mode(kept), '644');
});

test('on Windows nothing is changed and no folder is made', { skip: !windows }, () => {
  const paths = defaultPaths({}, path.join(root, 'windows'), 'win32');
  assert.deepEqual(protectFiles(paths), []);
  assert.equal(fs.existsSync(path.dirname(paths.tokenFile)), false);
});
