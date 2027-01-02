// A computer of the test's own for the real command line: a home folder, Stellwerk's folders and a free port. The
// hub runs in a process of its own, as a user starts it; other commands run in one each. With `posix` the ways for
// macOS and Linux are taken: on those systems as they are, on Windows with fake-posix.ts.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultPaths, type Paths } from '../../src/config.ts';

const CLI = path.join(import.meta.dirname, '..', '..', 'src', 'cli.ts');
const POSIX = pathToFileURL(path.join(import.meta.dirname, 'fake-posix.ts')).href;
/**
 * Windows has no signal another process could send; there the test tells the hub over a channel of its own, which
 * must not keep the process running when the hub does not start.
 */
const SIGNALS = `data:text/javascript,process.on('message', (name) => process.emit(name)); process.channel.unref();`;
/**
 * A command, and the start and the end of the hub, may take that long; then the process is killed, so that a mistake
 * fails the test instead of hanging it. How long the hub runs in between is up to the test.
 */
const LONGEST_MS = 30_000;

export const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

export interface Hub {
  child: ChildProcess;
  output: () => string;
  ended: Promise<number | null>;
}

export interface Machine {
  dir: string;
  env: NodeJS.ProcessEnv;
  paths: Paths;
  port: number;
  /** What Node.js needs in front of a program to take the ways of that system, as the command line does. */
  system: string[];
  /** The running hub, once its console says so (else the test fails with what it said); its output so far. */
  serve(): Promise<Hub>;
  /** The hub that does not start: its end and what it said. */
  refused(): Promise<{ status: number | null; output: string }>;
  /** Any other command to its end: its exit status and what it said. */
  run(...args: string[]): Promise<{ status: number | null; output: string }>;
}

/** A computer with a home folder of its own, where Stellwerk is configured for a free port. */
export async function machine(work: (m: Machine) => Promise<void>, { posix = false } = {}): Promise<void> {
  const windows = process.platform === 'win32';
  const system = posix && windows ? ['--import', POSIX] : [];
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-serve-')));
  const home = path.join(dir, 'home');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(dir, 'roaming'),
    LOCALAPPDATA: path.join(dir, 'local'),
    XDG_CONFIG_HOME: path.join(dir, 'xdg-config'),
    // A shell must not make something else of it: Codex' hooks name a file in there.
    XDG_STATE_HOME: path.join(dir, "xdg $state's"),
    CODEX_HOME: path.join(dir, 'codex'),
  };
  const paths = defaultPaths(env, home, posix && windows ? 'linux' : process.platform);
  for (const file of Object.values(paths)) if (file !== paths.hardwareDir) assert.ok(file.startsWith(dir), `${file} is the test's own`);
  const port = await freePort();
  fs.mkdirSync(path.dirname(paths.configFile), { recursive: true });
  fs.writeFileSync(paths.configFile, JSON.stringify({ port }));
  const children: ChildProcess[] = [];
  const start = async (): Promise<Hub & { runs: boolean }> => {
    const child =
      windows
        ? spawn(process.execPath, [...system, '--import', SIGNALS, CLI, 'serve'], { env, cwd: dir, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
        : spawn(process.execPath, [CLI, 'serve'], { env, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let output = '';
    const guard = setTimeout(() => child.kill('SIGKILL'), LONGEST_MS);
    const ended = new Promise<number | null>((resolve) => child.on('close', resolve));
    await new Promise<void>((resolve) => {
      for (const stream of [child.stdout!, child.stderr!]) {
        stream.setEncoding('utf8').on('data', (chunk: string) => {
          output += chunk;
          if (output.includes('Ctrl+C stops the hub.')) resolve();
        });
      }
      void ended.then(() => resolve());
    });
    clearTimeout(guard);
    return { child, output: () => output, ended, runs: output.includes('Ctrl+C stops the hub.') };
  };
  const serve = async () => {
    const hub = await start();
    assert.ok(hub.runs, `the hub did not start: ${hub.output()}`);
    return hub;
  };
  const refused = async () => {
    const hub = await start();
    if (hub.runs) hub.child.kill('SIGKILL');
    return { status: await hub.ended, output: hub.output() };
  };
  const run = async (...args: string[]) => {
    const child = spawn(process.execPath, [...system, CLI, ...args], { env, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    const guard = setTimeout(() => child.kill('SIGKILL'), LONGEST_MS);
    const status = await new Promise<number | null>((resolve) => child.on('close', resolve));
    clearTimeout(guard);
    return { status, output };
  };
  try {
    await work({ dir, env, paths, port, system, serve, refused, run });
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** Ends the hub as a closed terminal does. */
export function hangUp(child: ChildProcess): void {
  const guard = setTimeout(() => child.kill('SIGKILL'), LONGEST_MS);
  child.once('close', () => clearTimeout(guard));
  if (process.platform === 'win32') child.send('SIGHUP');
  else child.kill('SIGHUP');
}
