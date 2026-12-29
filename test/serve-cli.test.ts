// `stellwerk serve` as a user starts it: the real command line in a process of its own, with a home folder of
// the test. Where it keeps its files, that nobody else can open them (macOS and Linux), and how it ends.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { HOOK_PATH, defaultPaths, type Paths } from '../src/config.ts';
import { hookToken } from '../src/hub/hub.ts';

const CLI = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const TOKEN = 'cd'.repeat(32);
/**
 * Windows has no signal another process could send; there the test tells the hub over a channel of its own, which
 * must not keep the process running when the hub does not start.
 */
const SIGNALS = `data:text/javascript,process.on('message', (name) => process.emit(name)); process.channel.unref();`;
/** A process that has not ended by then is killed, so that a mistake fails the test instead of hanging it. */
const LONGEST_MS = 30_000;
const posix = process.platform === 'win32' ? { skip: 'Windows keeps permissions in another way' } : {};
const mode = (file: string) => (fs.statSync(file).mode & 0o777).toString(8);

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

interface Hub {
  child: ChildProcess;
  output: () => string;
  ended: Promise<number | null>;
}

interface Machine {
  dir: string;
  env: NodeJS.ProcessEnv;
  paths: Paths;
  port: number;
  /** The running hub, once its console says so (else the test fails with what it said); its output so far. */
  serve(): Promise<Hub>;
  /** The hub that does not start: its end and what it said. */
  refused(): Promise<{ status: number | null; output: string }>;
}

/** A computer with a home folder of its own, where Stellwerk is configured for a free port. */
async function machine(run: (m: Machine) => Promise<void>): Promise<void> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-serve-')));
  const home = path.join(dir, 'home');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(dir, 'roaming'),
    LOCALAPPDATA: path.join(dir, 'local'),
    XDG_CONFIG_HOME: path.join(dir, 'xdg-config'),
    XDG_STATE_HOME: path.join(dir, 'xdg-state'),
    CODEX_HOME: path.join(dir, 'codex'),
  };
  const paths = defaultPaths(env, home);
  for (const file of Object.values(paths)) if (file !== paths.hardwareDir) assert.ok(file.startsWith(dir), `${file} is the test's own`);
  const port = await freePort();
  fs.mkdirSync(path.dirname(paths.configFile), { recursive: true });
  fs.writeFileSync(paths.configFile, JSON.stringify({ port }));
  const children: ChildProcess[] = [];
  const start = async (): Promise<Hub & { runs: boolean }> => {
    const child =
      process.platform === 'win32'
        ? spawn(process.execPath, ['--import', SIGNALS, CLI, 'serve'], { env, cwd: dir, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
        : spawn(process.execPath, [CLI, 'serve'], { env, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let output = '';
    const guard = setTimeout(() => child.kill('SIGKILL'), LONGEST_MS);
    const ended = new Promise<number | null>((resolve) => child.on('close', resolve));
    void ended.then(() => clearTimeout(guard));
    await new Promise<void>((resolve) => {
      for (const stream of [child.stdout!, child.stderr!]) {
        stream.setEncoding('utf8').on('data', (chunk: string) => {
          output += chunk;
          if (output.includes('Ctrl+C stops the hub.')) resolve();
        });
      }
      void ended.then(() => resolve());
    });
    return { child, output: () => output, ended, runs: output.includes('Ctrl+C stops the hub.') };
  };
  const serve = async () => {
    const hub = await start();
    assert.ok(hub.runs, `the hub did not start: ${hub.output()}`);
    return hub;
  };
  const refused = async () => {
    const hub = await start();
    return { status: await hub.ended, output: hub.output() };
  };
  try {
    await run({ dir, env, paths, port, serve, refused });
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** Ends the hub as a closed terminal does. */
function hangUp(child: ChildProcess): void {
  if (process.platform === 'win32') child.send('SIGHUP');
  else child.kill('SIGHUP');
}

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
