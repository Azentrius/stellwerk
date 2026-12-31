// `stellwerk serve` as a user starts it: the real command line in a process of its own, with a home folder of
// the test. Where it keeps its files, that nobody else can open them (macOS and Linux), and how it ends.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, test } from 'node:test';
import { HOOK_PATH } from '../src/config.ts';
import { hookToken } from '../src/hub/hub.ts';
import { hangUp, machine } from './support/machine.ts';

const TOKEN = 'cd'.repeat(32);
const posix = process.platform === 'win32' ? { skip: 'Windows keeps permissions in another way' } : {};
const mode = (file: string) => (fs.statSync(file).mode & 0o777).toString(8);

/** A permission request as Claude Code sends it; resolves with the hub's answer. */
function permissionRequest(port: number): Promise<{ status?: number; body: string }> {
  const body = JSON.stringify({ hook_event_name: 'PermissionRequest', session_id: 's', cwd: '/projects/shop', tool_name: 'Bash', tool_input: { command: 'git push' } });
  return new Promise((resolve, reject) => {
    const headers = { Authorization: `Bearer ${hookToken(TOKEN)}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: HOOK_PATH, agent: false, headers });
    req.on('response', (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (chunk: string) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function until(what: string, met: () => boolean): Promise<void> {
  for (const end = Date.now() + 10_000; !met(); ) {
    assert.ok(Date.now() < end, `within 10 s: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('stellwerk serve', { concurrency: true }, () => {
  test("a closed terminal ends the hub in order: what it held goes back to the app, and the session is kept", async () => {
    await machine(async (m) => {
      fs.mkdirSync(path.dirname(m.paths.tokenFile), { recursive: true });
      fs.writeFileSync(m.paths.tokenFile, `${TOKEN}\n`);
      // The raw log says when the hub has the request.
      fs.writeFileSync(m.paths.configFile, JSON.stringify({ port: m.port, debugRawLog: true }));
      const hub = await m.serve();
      assert.match(hub.output(), new RegExp(`on http://127\\.0\\.0\\.1:${m.port}`), hub.output());
      let answer: { status?: number; body: string } | null = null;
      const reply = permissionRequest(m.port).then((a) => (answer = a));
      await until('the hub has the request', () => fs.existsSync(m.paths.rawLogFile) && fs.readFileSync(m.paths.rawLogFile, 'utf8').includes('git push'));
      assert.equal(answer, null, `held, not answered: ${hub.output()}`);
      // The terminal is gone, so nothing the hub prints from here on arrives anywhere.
      hub.child.stdout!.destroy();
      hub.child.stderr!.destroy();
      hangUp(hub.child);
      assert.deepEqual(await reply, { status: 200, body: '' }, 'no decision: the app asks');
      assert.equal(await hub.ended, 0, hub.output());
      const audit = fs.readFileSync(m.paths.auditFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { result: string; note?: string });
      assert.deepEqual(audit.map((a) => [a.result, a.note]), [['handed-to-app', 'hub stopped']]);
      assert.match(fs.readFileSync(m.paths.sessionsFile, 'utf8'), /projects/);
    });
  });

  test('a new installation: folders and files only the user can open', posix, async () => {
    await machine(async (m) => {
      fs.rmSync(path.dirname(m.paths.configFile), { recursive: true });
      fs.mkdirSync(path.dirname(m.paths.configFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(m.paths.configFile, JSON.stringify({ port: m.port }), { mode: 0o600 });
      const hub = await m.serve();
      assert.match(hub.output(), /A new token was created/, hub.output());
      assert.doesNotMatch(hub.output(), /Other users of this computer/);
      const data = path.dirname(m.paths.tokenFile);
      assert.equal(mode(data), '700');
      for (const name of fs.readdirSync(data)) if (fs.statSync(path.join(data, name)).isFile()) assert.equal(mode(path.join(data, name)), '600', name);
      assert.ok(fs.existsSync(m.paths.displayStartFile));
      hangUp(hub.child);
      assert.equal(await hub.ended, 0);
    });
  });

  test('folders and files others could open are closed at the start, and named once', posix, async () => {
    await machine(async (m) => {
      const data = path.dirname(m.paths.tokenFile);
      fs.mkdirSync(data, { recursive: true });
      const files = [m.paths.tokenFile, m.paths.auditFile, m.paths.hubLogFile, `${m.paths.hubLogFile}.1`, m.paths.configFile];
      for (const file of files) if (!fs.existsSync(file)) fs.writeFileSync(file, file === m.paths.tokenFile ? `${TOKEN}\n` : '');
      for (const file of files) fs.chmodSync(file, 0o644);
      for (const dir of [data, path.dirname(m.paths.configFile)]) fs.chmodSync(dir, 0o755);
      const first = await m.serve();
      for (const file of files) assert.equal(mode(file), '600', file);
      for (const dir of [data, path.dirname(m.paths.configFile)]) assert.equal(mode(dir), '700', dir);
      const said = first.output().split('\n').find((line) => line.startsWith('Other users of this computer')) ?? '';
      for (const file of [data, ...files]) assert.ok(said.includes(file), `${file} in: ${first.output()}`);
      assert.doesNotMatch(first.output(), new RegExp(TOKEN), 'never the token itself');
      hangUp(first.child);
      assert.equal(await first.ended, 0, first.output());
      const second = await m.serve();
      assert.doesNotMatch(second.output(), /Other users of this computer/, 'nothing left to close');
      hangUp(second.child);
      assert.equal(await second.ended, 0, second.output());
    });
  });

  test('a token that is a link to another file stops the start, and that file stays as it is', posix, async () => {
    await machine(async (m) => {
      const elsewhere = path.join(m.dir, 'elsewhere');
      fs.writeFileSync(elsewhere, `${TOKEN}\n`, { mode: 0o644 });
      fs.chmodSync(elsewhere, 0o644);
      fs.mkdirSync(path.dirname(m.paths.tokenFile), { recursive: true });
      fs.symlinkSync(elsewhere, m.paths.tokenFile);
      const { status, output } = await m.refused();
      assert.equal(status, 1, output);
      assert.match(output, /starts only when its files are yours alone/);
      assert.ok(output.includes(m.paths.tokenFile) && /a link/.test(output), output);
      assert.equal(mode(elsewhere), '644');
    });
  });
});
