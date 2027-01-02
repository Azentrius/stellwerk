// `stellwerk update` as a user runs it: the real command line in a process of its own, with a made-up
// release, temporary folders and Windows made up by test/support/fake-windows.ts (screens and tasks; every
// program it would start is written down, none runs, no task changes). Which screen the new version's
// setup gets, and that a screen that cannot be told, or a display task Task Scheduler cannot read, stops
// the update before anything changes; only a task Task Scheduler reports as missing is a first setup.
// What it does after the setup, in order: Codex' hooks, the hub, the display when it moves, previous
// releases; Codex' hooks that cannot be read stop it before, or keep the previous releases after.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { DISPLAY_TASK, HUB_TASK, displayTask, taskXml, type Screen } from '../src/setup/autostart.ts';
import { withStellwerkCodexHooks } from '../src/setup/codex-settings.ts';
import { withStellwerkCursorHooks } from '../src/setup/cursor-settings.ts';
import { zip } from '../tools/package.ts';
import type { Call, FakeWindows, TaskFault } from './support/fake-windows.ts';

const ROOT = path.join(import.meta.dirname, '..');
const CLI = path.join(ROOT, 'src', 'cli.ts');
const FAKE = pathToFileURL(path.join(import.meta.dirname, 'support', 'fake-windows.ts')).href;
const VERSION = '9.9.9';

const screen = (n: number, x: number, y: number, width: number, height: number): Screen => ({
  name: `\\\\.\\DISPLAY${n}`,
  primary: n === 1,
  x,
  y,
  width,
  height,
});
const MAIN = screen(1, 0, 0, 3440, 1440);
const SIDE = screen(2, 3440, 0, 1920, 1080);
const DESK = screen(3, 0, 1440, 1920, 720);
const DESK_TOO = screen(4, 1920, 1440, 1920, 720);

/** The display task as an earlier setup registered it, for that screen. */
function displayTaskOn(on: Screen): string {
  const task = displayTask({
    edge: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    url: 'file:///C:/Users/dev/AppData/Local/stellwerk/display.html',
    profileDir: 'C:\\Users\\dev\\AppData\\Local\\stellwerk\\edge-display',
    screen: on,
    root: 'C:\\Stellwerk',
  });
  return taskXml(task, 'PC\\dev');
}

interface Outcome {
  status: number | null;
  output: string;
  calls: Call[];
  /** The release's folder was written. */
  unpacked: boolean;
  /** The arguments of the new version's setup, when it was started. */
  setup: string[] | null;
  /** The folders in the releases folder afterwards. */
  releases: string[];
  /** Codex' hooks.json afterwards, when there is one. */
  codexHooks: string | null;
  /** The forwarder at its place afterwards, when there is one. */
  forwarder: string | null;
}

/**
 * What else the machine has: Codex' hooks.json (a string as it is; a function gets the forwarder's place),
 * release folders set up before.
 */
interface Before {
  codexHooks?: Record<string, unknown> | string | ((forwarder: string) => string);
  releases?: string[];
  /** The folder that stands for %LOCALAPPDATA% (default "local"). */
  localAppData?: string;
  /** Cursor's hooks.json, as text or made for the place of Stellwerk's forwarder. */
  cursorHooks?: string | ((forwarder: string) => unknown);
  /** Whether Stellwerk's forwarder for Cursor is there. */
  cursorForwarder?: boolean;
  /** The release is from before 0.22.0: it has no forwarder for Cursor. */
  beforeCursor?: boolean;
}

/** Runs `stellwerk update <release> --yes …` against the made-up Windows. */
/** Runs a program to its end; what it printed, and its exit status (null when it had to be ended). */
function run(command: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', reject);
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

async function update(windows: Pick<FakeWindows, 'screens' | 'faults' | 'hub' | 'display' | 'codexUnreadable' | 'failing'> & { tasks?: Record<string, string> } & Before, ...extra: string[]): Promise<Outcome> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-update-cli-'));
  try {
    const name = `stellwerk-${VERSION}.zip`;
    const release = zip(
      [
        { name: `stellwerk-${VERSION}/package.json`, data: Buffer.from(`{"name":"stellwerk","version":"${VERSION}"}`) },
        { name: `stellwerk-${VERSION}/dist/cli.js`, data: Buffer.from('// a made-up release') },
        ...(windows.beforeCursor ? [] : [{ name: `stellwerk-${VERSION}/dist/cursor/hook.js`, data: Buffer.from('// its forwarder for Cursor') }]),
      ],
      315532800,
    );
    const downloads = path.join(dir, 'downloads');
    fs.mkdirSync(downloads);
    fs.writeFileSync(path.join(downloads, name), release);
    fs.writeFileSync(path.join(downloads, 'SHA256SUMS'), `${createHash('sha256').update(release).digest('hex')}  ${name}\n`);
    const fake: FakeWindows = {
      screens: windows.screens,
      tasks: windows.tasks ?? {},
      faults: windows.faults,
      hub: windows.hub,
      display: windows.display,
      codexUnreadable: windows.codexUnreadable,
      failing: windows.failing,
      calls: path.join(dir, 'calls.jsonl'),
    };
    fs.writeFileSync(fake.calls, '');
    const local = path.join(dir, windows.localAppData ?? 'local');
    const releases = path.join(local, 'stellwerk', 'releases');
    for (const folder of windows.releases ?? []) {
      fs.mkdirSync(path.join(releases, folder, 'dist', 'codex'), { recursive: true });
      fs.writeFileSync(path.join(releases, folder, 'dist', 'codex', 'hook.js'), '// a release set up before');
    }
    const codexHome = path.join(dir, 'codex');
    const forwarder = path.join(local, 'stellwerk', 'codex', 'hook.mjs');
    if (windows.codexHooks !== undefined) {
      fs.mkdirSync(codexHome, { recursive: true });
      const hooks = windows.codexHooks;
      const text = typeof hooks === 'function' ? hooks(forwarder) : typeof hooks === 'string' ? hooks : JSON.stringify(hooks);
      fs.writeFileSync(path.join(codexHome, 'hooks.json'), text);
    }
    const cursorForwarder = path.join(local, 'stellwerk', 'cursor', 'hook.mjs');
    const cursorHooks = path.join(dir, 'home', '.cursor', 'hooks.json');
    if (windows.cursorHooks !== undefined) {
      fs.mkdirSync(path.dirname(cursorHooks), { recursive: true });
      fs.writeFileSync(cursorHooks, typeof windows.cursorHooks === 'string' ? windows.cursorHooks : JSON.stringify(windows.cursorHooks(cursorForwarder)));
    }
    if (windows.cursorForwarder) {
      fs.mkdirSync(path.dirname(cursorForwarder), { recursive: true });
      fs.writeFileSync(cursorForwarder, '// the one of the version before');
    }
    const result = await run(process.execPath, ['--import', FAKE, CLI, 'update', path.join(downloads, name), '--yes', ...extra], {
      ...process.env,
      APPDATA: path.join(dir, 'roaming'),
      LOCALAPPDATA: local,
      USERPROFILE: path.join(dir, 'home'),
      HOME: path.join(dir, 'home'),
      CODEX_HOME: codexHome,
      STELLWERK_FAKE_WINDOWS: JSON.stringify(fake),
    }, 45_000);
    const calls = fs
      .readFileSync(fake.calls, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Call);
    const setup = calls.find((c) => c.via === 'spawnSync' && c.args.includes('autostart'));
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      calls,
      unpacked: fs.existsSync(path.join(local, 'stellwerk', 'releases', `stellwerk-${VERSION}`)),
      setup: setup ? setup.args.slice(setup.args.indexOf('autostart')) : null,
      releases: fs.existsSync(releases) ? fs.readdirSync(releases).sort() : [],
      codexHooks: fs.existsSync(path.join(codexHome, 'hooks.json')) ? fs.readFileSync(path.join(codexHome, 'hooks.json'), 'utf8') : null,
      forwarder: fs.existsSync(forwarder) ? fs.readFileSync(forwarder, 'utf8') : null,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Only asked: the screen list, a task (schtasks /Query, Task Scheduler's error code); changes nothing. */
const asked = (c: Call) => c.asked === 'screens' || c.asked === 'task' || (c.command === 'schtasks' && c.args[0] === '/Query');
/** The hub's task ended or run. */
const hubTask = (c: Call, action: '/End' | '/Run') => c.command === 'schtasks' && c.args[0] === action && c.args.includes(HUB_TASK);
/** The display's task ended or run. */
const displayAction = (c: Call, action: '/End' | '/Run') => c.command === 'schtasks' && c.args[0] === action && c.args.includes(DISPLAY_TASK);

/**
 * Set up, with the display on that screen; only the screen list, task queries, npm, the setup and the hub's
 * task ran, and the display's task when it moved to another screen: then after the hub, ended, its Edge
 * waited for, run once. Else it reloads by itself.
 */
function setUpOn(outcome: Outcome, number: number, moved = false): void {
  assert.equal(outcome.status, 0, outcome.output);
  assert.ok(outcome.unpacked, 'the release was unpacked');
  assert.deepEqual(outcome.setup, ['autostart', 'install', '--yes', '--screen', String(number)]);
  const started = outcome.calls.filter((c) => c.via === 'spawnSync');
  const forwarders = started.slice(2).map((c) => c.args.slice(1).join(' '));
  const known = ['cursor install --yes', 'codex install --yes'];
  assert.deepEqual(forwarders, known.filter((step) => forwarders.includes(step)), "npm ci, the new setup and maybe Cursor's and Codex' forwarders, nothing else");
  assert.deepEqual(started[0]!.args.slice(1), ['ci', '--omit=dev']);
  const ended = outcome.calls.findIndex((c) => hubTask(c, '/End'));
  const run = outcome.calls.findIndex((c) => hubTask(c, '/Run'));
  assert.ok(ended > outcome.calls.lastIndexOf(started.at(-1)!) && run > ended, 'then the hub was ended and started again');
  const display = (c: Call) => moved && (displayAction(c, '/End') || displayAction(c, '/Run') || c.asked === 'edge');
  assert.ok(
    outcome.calls.every((c) => c.via === 'spawnSync' || asked(c) || hubTask(c, '/End') || hubTask(c, '/Run') || display(c)),
    'besides that the update changes no task',
  );
  assert.match(outcome.output, new RegExp(`full screen on screen ${number} `));
  if (moved) {
    const closed = outcome.calls.findIndex((c) => displayAction(c, '/End'));
    const waited = outcome.calls.findIndex((c, i) => i > closed && c.asked === 'edge');
    const opened = outcome.calls.findIndex((c) => displayAction(c, '/Run'));
    assert.ok(run < closed && closed < waited && waited < opened, `then the display: ended (${closed}), its Edge gone (${waited}), run (${opened})`);
    assert.equal(outcome.calls.filter((c) => displayAction(c, '/Run')).length, 1, 'run once');
    assert.match(outcome.calls[waited]!.task ?? '', /[\\/]stellwerk[\\/]edge-display$/, "only the display's own Edge is waited for");
    assert.match(outcome.output, new RegExp(`the display \\(task "Stellwerk display"\\) on screen ${number};`));
    assert.match(outcome.output, new RegExp(`Stellwerk 9\\.9\\.9 runs; the display started again on screen ${number}\\.`));
  } else {
    assert.ok(!outcome.calls.some((c) => displayAction(c, '/End') || displayAction(c, '/Run') || c.asked === 'edge'), 'the display reloads by itself');
    assert.match(outcome.output, /Stellwerk 9\.9\.9 runs; the display loads the new page by itself/);
  }
}

/** Stopped with that message before anything changed: nothing unpacked, nothing started. */
function stoppedBefore(outcome: Outcome, message: RegExp): void {
  assert.equal(outcome.status, 1, outcome.output);
  assert.match(outcome.output, message);
  assert.equal(outcome.unpacked, false, 'nothing was unpacked');
  assert.deepEqual(
    outcome.calls.filter((c) => c.via === 'spawnSync'),
    [],
    'neither npm nor a setup was started',
  );
  assert.ok(outcome.calls.every(asked), 'no task was changed');
}

describe('stellwerk update', { concurrency: true }, () => {
  test('--screen 2 reaches the setup of the new version', async () => {
    setUpOn(await update({ screens: [MAIN, SIDE, DESK] }, '--screen', '2'), 2);
  });

  test('without --screen the display stays on the screen its task uses, also when that is not the 1920×720 one', async () => {
    const tasks = { [HUB_TASK]: '<Task/>', [DISPLAY_TASK]: displayTaskOn(SIDE) };
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], tasks }), 2);
    // On the only 1920×720 screen it stays there too.
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(DESK) } }), 3);
  });

  test('with several 1920×720 screens the display stays on the one its task uses', async () => {
    setUpOn(await update({ screens: [MAIN, DESK, DESK_TOO], tasks: { [DISPLAY_TASK]: displayTaskOn(DESK_TOO) } }), 3);
  });

  test('a screen given with --screen comes before the one the task uses', async () => {
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(SIDE) } }, '--screen', '3'), 3, true);
  });

  test('a first setup takes the only 1920×720 screen', async () => {
    setUpOn(await update({ screens: [MAIN, SIDE, DESK] }), 3);
  });

  test('a first setup without a 1920×720 screen, or with several, asks for --screen before anything changes', async () => {
    stoppedBefore(await update({ screens: [MAIN, SIDE] }), /No screen has 1920×720\. Choose one with --screen <number>/);
    stoppedBefore(await update({ screens: [MAIN, DESK, DESK_TOO] }), /Several screens have 1920×720\. Choose one with --screen <number>/);
    setUpOn(await update({ screens: [MAIN, DESK, DESK_TOO] }, '--screen', '2'), 2);
  });

  test('when the screen of the display task is gone, the update asks for --screen instead of moving the display', async () => {
    const tasks = { [DISPLAY_TASK]: displayTaskOn(DESK) };
    stoppedBefore(await update({ screens: [MAIN, SIDE], tasks }), /shows the display at 0,1440 in 1920×720, where no screen is now\. Choose one with --screen/);
    // Not even to the only 1920×720 screen there is now.
    stoppedBefore(await update({ screens: [MAIN, DESK_TOO], tasks }), /where no screen is now/);
    setUpOn(await update({ screens: [MAIN, SIDE], tasks }, '--screen', '2'), 2, true);
  });

  test('a display task that names no screen is not overwritten by a guess', async () => {
    const plain = displayTaskOn(DESK).replace(/ --window-position=[\d,-]+ --window-size=[\d,]+/, '');
    assert.doesNotMatch(plain, /--window-/);
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: plain } }), /names no screen\. Choose one with --screen/);
  });

  // A display task without its position, its size or both: where its display is cannot be told.
  const unplaced = [
    ['position', / --window-position=[\d,-]+/],
    ['size', / --window-size=[\d,]+/],
    ['position and size', / --window-position=[\d,-]+ --window-size=[\d,]+/],
  ] as const;

  test('a display task without position, size or both stops the update without --screen', async () => {
    for (const [missing, flags] of unplaced) {
      const task = displayTaskOn(DESK).replace(flags, '');
      assert.notEqual(task, displayTaskOn(DESK), `the ${missing} is gone`);
      stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: task } }), /names no screen\. Choose one with --screen/);
    }
  });

  test('with --screen such a display starts again on that screen, also when it might be there already', async () => {
    for (const [missing, flags] of unplaced) {
      for (const on of [SIDE, DESK]) {
        const task = displayTaskOn(on).replace(flags, '');
        const outcome = await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: task } }, '--screen', '3');
        // After the hub: the display's task ended, its Edge waited for, the task run once.
        assert.doesNotThrow(() => setUpOn(outcome, 3, true), `without its ${missing}, from ${on.width}×${on.height}`);
      }
    }
  });

  // Task Scheduler's error codes (HRESULTs): not there, access denied, its service not reachable.
  const NOT_FOUND = -2147024894;
  const ACCESS_DENIED = -2147024891;
  const UNREACHABLE = -2147023174;
  const unreadable = (detail: RegExp) =>
    new RegExp(`could not read the task "Stellwerk display": ${detail.source}[\\s\\S]*Nothing was changed`);

  test('a display task Task Scheduler cannot read stops the update, instead of counting as a first setup', async () => {
    const tasks = { [DISPLAY_TASK]: displayTaskOn(SIDE) };
    const faults = { [DISPLAY_TASK]: { query: 'FEHLER: Zugriff verweigert', code: ACCESS_DENIED } };
    const denied = await update({ screens: [MAIN, SIDE, DESK], tasks, faults });
    stoppedBefore(denied, unreadable(/FEHLER: Zugriff verweigert \(code 0x80070005\)/));
    assert.ok(denied.calls.some((c) => c.asked === 'task' && c.task === DISPLAY_TASK), 'Task Scheduler was asked');
    // A screen given does not get round it: the new version could not replace the task either.
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], tasks, faults }, '--screen', '3'), unreadable(/FEHLER: Zugriff verweigert/));
    // schtasks' words do not count: "cannot find" with the code for access denied is no missing task.
    const words = { [DISPLAY_TASK]: { query: 'ERROR: The system cannot find the file specified.', code: ACCESS_DENIED } };
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], faults: words }), unreadable(/ERROR: The system cannot find the file specified\. \(code 0x80070005\)/));
  });

  test('when Task Scheduler cannot be reached, or asking it fails, the update stops the same way', async () => {
    const unreachable = { [DISPLAY_TASK]: { query: 'FEHLER: Der RPC-Server ist nicht verfügbar.', code: UNREACHABLE } };
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], faults: unreachable }), unreadable(/FEHLER: Der RPC-Server ist nicht verfügbar\. \(code 0x800706ba\)/));
    const broken = { [DISPLAY_TASK]: { query: 'FEHLER: Unbekannter Fehler', powershell: 'Die Aufgabenplanung antwortet nicht.' } };
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], faults: broken }), unreadable(/FEHLER: Unbekannter Fehler; Die Aufgabenplanung antwortet nicht\./));
    // Task Scheduler says the task is there although schtasks could not find it: no first setup either.
    const there = { [DISPLAY_TASK]: { query: 'FEHLER: Das System kann die angegebene Datei nicht finden.', code: 0 } };
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], faults: there }), unreadable(/.*\(code 0x0\)/));
  });

  test('a display task that is there but whose definition cannot be read stops the update the same way', async () => {
    const tasks = { [DISPLAY_TASK]: displayTaskOn(SIDE) };
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], tasks, faults: { [DISPLAY_TASK]: { xml: 'FEHLER: Zugriff verweigert' } } }), unreadable(/FEHLER: Zugriff verweigert/));
  });

  test('a display task Task Scheduler says is not there is a first setup, in whatever language schtasks answers', async () => {
    // German, by default.
    const german = await update({ screens: [MAIN, SIDE, DESK] });
    setUpOn(german, 3);
    assert.ok(german.calls.some((c) => c.asked === 'task' && c.task === DISPLAY_TASK), 'Task Scheduler was asked');
    for (const query of ['ERROR: The system cannot find the file specified.', 'ERREUR : le fichier spécifié est introuvable.', '']) {
      setUpOn(await update({ screens: [MAIN, SIDE, DESK], faults: { [DISPLAY_TASK]: { query, code: NOT_FOUND } } }), 3);
    }
    // The hub task alone does not make it an update of the display task.
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], tasks: { [HUB_TASK]: '<Task/>' } }), 3);
  });

  test('a --screen that is no number, or names no screen, stops the update before anything changes', async () => {
    for (const value of ['0', 'two', '-1', '1.5']) {
      stoppedBefore(await update({ screens: [MAIN, SIDE, DESK] }, `--screen=${value}`), /--screen takes the number of a screen/);
    }
    stoppedBefore(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(DESK) } }, '--screen', '4'), /There is no screen 4/);
  });

  // ---------- the update in one step: Codex' hooks, the hub, previous releases ----------

  const OLD = 'stellwerk-0.5.3';
  /** Codex' hooks as an earlier version set them up, next to a hook of someone else. */
  const codexHooksOf = (folder: string) => ({
    hooks: {
      Stop: [
        { hooks: [{ type: 'command', command: `node C:\\Users\\dev\\AppData\\Local\\stellwerk\\releases\\${folder}\\dist\\codex\\hook.js`, timeout: 5 }] },
        { hooks: [{ type: 'command', command: 'notify-me.exe', timeout: 5 }] },
      ],
    },
  });

  /** The forwarder's place, in the file as JSON writes it: on Windows each backslash doubled. */
  const IN_PLACE = /local(\\\\|\/)stellwerk\1codex\1hook\.mjs/;

  test("Codex' hooks that run the forwarder of a version before move to its place; others stay as they are", async () => {
    const moved = await update({ screens: [MAIN, SIDE, DESK], codexHooks: codexHooksOf(OLD) });
    setUpOn(moved, 3);
    const codex = moved.calls.filter((c) => c.via === 'spawnSync' && c.args.includes('codex'));
    assert.equal(codex.length, 1);
    assert.match(codex[0]!.args[0]!, /stellwerk-9\.9\.9[\\/]dist[\\/]cli\.js$/, "the new version's own command");
    assert.deepEqual(codex[0]!.args.slice(1), ['codex', 'install', '--yes']);
    assert.match(moved.codexHooks ?? '', IN_PLACE);
    assert.equal(moved.forwarder, '// the forwarder of stellwerk-9.9.9');
    assert.doesNotMatch(moved.codexHooks ?? '', new RegExp(OLD));
    assert.match(moved.codexHooks ?? '', /notify-me\.exe/);
    assert.match(moved.output, /allow the changed hooks there/);

    const others = await update({ screens: [MAIN, SIDE, DESK], codexHooks: { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify-me.exe' }] }] } } });
    setUpOn(others, 3);
    assert.ok(!others.calls.some((c) => c.args.includes('codex')), 'without Stellwerk in them, Codex is left alone');
    assert.doesNotMatch(others.output, /allow the changed hooks/);
  });

  test("Codex' hooks that run the forwarder at its place stay as they are, so nothing is to be allowed again", async () => {
    // Laid out differently than Stellwerk would, and with someone else's hook behind its own.
    let written = '';
    const outcome = await update({
      screens: [MAIN, SIDE, DESK],
      releases: [OLD],
      codexHooks: (forwarder) => {
        const settings = withStellwerkCodexHooks({}, forwarder) as { hooks: Record<string, unknown[]> };
        settings.hooks.Stop!.push({ hooks: [{ type: 'command', command: 'notify-me.exe', timeout: 5 }] });
        return (written = JSON.stringify(settings, null, 4));
      },
    });
    setUpOn(outcome, 3);
    assert.equal(outcome.calls.filter((c) => c.via === 'spawnSync' && c.args.includes('codex')).length, 1, "the new version's own command");
    assert.equal(outcome.forwarder, '// the forwarder of stellwerk-9.9.9', 'the forwarder is the new one');
    assert.equal(outcome.codexHooks, written, 'the hooks are the same to the byte');
    assert.match(outcome.output, /the forwarder of Codex' hooks is replaced by its own;/);
    assert.doesNotMatch(outcome.output, /allow/);
    assert.deepEqual(outcome.releases, ['stellwerk-9.9.9'], 'no hook holds the previous release');
  });

  test('then the hub starts again from the new version; its task, not the display, is ended and run', async () => {
    const outcome = await update({ screens: [MAIN, SIDE, DESK] });
    setUpOn(outcome, 3);
    assert.ok(!outcome.calls.some((c) => c.command === 'schtasks' && c.args.includes(DISPLAY_TASK) && c.args[0] !== '/Query'), 'the display reloads by itself');
    assert.match(outcome.output, /loads the new page by itself/);
    // No hub running before (the first setup): it is started all the same.
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], hub: { running: false } }), 3);
  });

  test('previous releases go once the hub and Codex run the new one; --keep-previous keeps them', async () => {
    const releases = [OLD, 'stellwerk-0.5.4', 'notes'];
    const gone = await update({ screens: [MAIN, SIDE, DESK], releases, codexHooks: codexHooksOf(OLD) });
    setUpOn(gone, 3);
    assert.deepEqual(gone.releases, ['notes', 'stellwerk-9.9.9'], 'what is not a release stays');
    assert.match(gone.output, /the previous releases go: stellwerk-0\.5\.3, stellwerk-0\.5\.4/);
    const kept = await update({ screens: [MAIN, SIDE, DESK], releases }, '--keep-previous');
    setUpOn(kept, 3);
    assert.deepEqual(kept.releases, ['notes', OLD, 'stellwerk-0.5.4', 'stellwerk-9.9.9']);
    assert.doesNotMatch(kept.output, /previous release/);
  });

  test('when the hub does not follow its task, the update says so and keeps the previous release', async () => {
    const otherwise = await update({ screens: [MAIN, SIDE, DESK], releases: [OLD], hub: { endsWithTask: false } });
    assert.equal(otherwise.status, 1, otherwise.output);
    assert.match(otherwise.output, /A hub not started by its task still listens on 127\.0\.0\.1:\d+\. Stop it/);
    assert.ok(!otherwise.calls.some((c) => hubTask(c, '/Run')), 'not run a second time');
    assert.deepEqual(otherwise.releases, [OLD, 'stellwerk-9.9.9']);
  });

  test('when the hub does not start again, the update says where to look and keeps the previous release', async () => {
    const silent = await update({ screens: [MAIN, SIDE, DESK], releases: [OLD], hub: { starts: false } });
    assert.equal(silent.status, 1, silent.output);
    assert.match(silent.output, /The hub did not start again; its messages are in .*hub\.log/);
    assert.deepEqual(silent.releases, [OLD, 'stellwerk-9.9.9']);
  });

  test("when Codex' hooks cannot be moved, nothing after it happens and the previous release stays", async () => {
    const outcome = await update({ screens: [MAIN, SIDE, DESK], releases: [OLD], codexHooks: codexHooksOf(OLD), failing: 'codex' });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /codex install --yes in .* failed/);
    assert.ok(!outcome.calls.some((c) => hubTask(c, '/End')), 'the hub was left as it was');
    assert.deepEqual(outcome.releases, [OLD, 'stellwerk-9.9.9']);
    assert.match(outcome.codexHooks ?? '', new RegExp(OLD));
  });

  // ---------- Cursor's forwarder ----------

  test("Cursor's forwarder is renewed where it is in use, before the hub starts again", async () => {
    const cursorHooks = (forwarder: string) => withStellwerkCursorHooks({}, forwarder);
    const outcome = await update({ screens: [MAIN, SIDE, DESK], cursorHooks, cursorForwarder: true });
    setUpOn(outcome, 3);
    assert.match(outcome.output, /the forwarder of Cursor's hooks is replaced by its own/);
    const renewed = outcome.calls.findIndex((c) => c.via === 'spawnSync' && c.args.slice(-3).join(' ') === 'cursor install --yes');
    assert.ok(renewed >= 0 && renewed < outcome.calls.findIndex((c) => hubTask(c, '/End')), 'in this order');
    const back = await update({ screens: [MAIN, SIDE, DESK], cursorHooks, cursorForwarder: true, beforeCursor: true });
    setUpOn(back, 3);
    assert.ok(!back.calls.some((c) => c.args.includes('cursor')), 'a release that does not know Cursor is not asked');
  });

  test("Cursor's hooks that cannot be read stop the update only where Stellwerk is in them", async () => {
    const used = await update({ screens: [MAIN, SIDE, DESK], cursorHooks: '{"hooks": {', cursorForwarder: true });
    stoppedBefore(used, /Cursor's hooks could not be read \(.*hooks\.json\): [\s\S]*Nothing was changed\. Repair or remove that file/);
    for (const cursorHooks of ['{"hooks": {', () => ({ version: 1, hooks: { stop: [{ command: 'notify-me.exe' }] } })]) {
      const outcome = await update({ screens: [MAIN, SIDE, DESK], cursorHooks });
      setUpOn(outcome, 3);
      assert.ok(!outcome.calls.some((c) => c.args.includes('cursor')));
    }
  });

  // ---------- Codex' hooks that cannot be read ----------

  test("Codex' hooks that cannot be read, or are no JSON object, stop the update before anything changes", async () => {
    const stopped = (detail: RegExp) => new RegExp(`Codex' hooks could not be read: ${detail.source}[\\s\\S]*Nothing was changed\\. Repair or remove that file`);
    const releases = [OLD];
    const denied = await update({ screens: [MAIN, SIDE, DESK], releases, codexHooks: codexHooksOf(OLD), codexUnreadable: 'always' });
    stoppedBefore(denied, stopped(/EACCES: permission denied, open '.*hooks\.json'/));
    assert.deepEqual(denied.releases, [OLD], 'the release its forwarder may run stays');
    assert.ok(!denied.calls.some((c) => hubTask(c, '/End')), 'the hub was not touched');
    for (const broken of ['{"hooks": {', '[]', 'null']) {
      const outcome = await update({ screens: [MAIN, SIDE, DESK], releases, codexHooks: broken });
      stoppedBefore(outcome, stopped(broken === '{"hooks": {' ? /.*hooks\.json is not valid JSON: / : /.*hooks\.json is not a JSON object\./));
      assert.equal(outcome.codexHooks, broken, 'the file is left as it was');
      assert.deepEqual(outcome.releases, [OLD]);
    }
  });

  test("Codex' hooks that cannot be read at the cleanup keep the previous releases; the update itself is done", async () => {
    const outcome = await update({ screens: [MAIN, SIDE, DESK], releases: [OLD, 'stellwerk-0.5.4'], codexHooks: codexHooksOf(OLD), codexUnreadable: 'at-cleanup' });
    setUpOn(outcome, 3);
    assert.ok(outcome.calls.some((c) => c.via === 'spawnSync' && c.args.includes('codex')), "Codex' hooks were moved before");
    assert.deepEqual(outcome.releases, [OLD, 'stellwerk-0.5.4', 'stellwerk-9.9.9'], 'whether a forwarder still runs them cannot be told');
    assert.match(outcome.output, /stellwerk-0\.5\.3 stays: Codex' hooks could not be read: EACCES: permission denied, open '.*hooks\.json'/);
    assert.match(outcome.output, /stellwerk-0\.5\.4 stays: Codex' hooks could not be read/);
    assert.doesNotMatch(outcome.output, /Removed/);
  });

  test("Codex' hooks that are missing or run no Stellwerk leave Codex alone, and the previous releases go", async () => {
    const releases = [OLD, 'stellwerk-0.5.4'];
    const missing = await update({ screens: [MAIN, SIDE, DESK], releases });
    setUpOn(missing, 3);
    assert.ok(!missing.calls.some((c) => c.args.includes('codex')));
    assert.equal(missing.codexHooks, null, 'no hooks.json was made');
    assert.deepEqual(missing.releases, ['stellwerk-9.9.9']);
    const foreign = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify-me.exe' }] }] } };
    const others = await update({ screens: [MAIN, SIDE, DESK], releases, codexHooks: foreign });
    setUpOn(others, 3);
    assert.ok(!others.calls.some((c) => c.args.includes('codex')));
    assert.deepEqual(JSON.parse(others.codexHooks ?? ''), foreign, 'left as it was');
    assert.deepEqual(others.releases, ['stellwerk-9.9.9']);
  });

  test("with --keep-previous Codex' hooks still move, and the release they ran before stays", async () => {
    const outcome = await update({ screens: [MAIN, SIDE, DESK], releases: [OLD], codexHooks: codexHooksOf(OLD) }, '--keep-previous');
    setUpOn(outcome, 3);
    assert.match(outcome.codexHooks ?? '', IN_PLACE);
    assert.doesNotMatch(outcome.codexHooks ?? '', new RegExp(OLD));
    assert.deepEqual(outcome.releases, [OLD, 'stellwerk-9.9.9']);
    assert.doesNotMatch(outcome.output, /previous release|stays|Removed/);
  });

  // ---------- the display moved to another screen ----------

  test('a display moved from screen 2 to 3 starts again there, after the setup and the hub', async () => {
    const outcome = await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(SIDE) }, releases: [OLD], codexHooks: codexHooksOf(OLD) }, '--screen', '3');
    setUpOn(outcome, 3, true);
    // The whole order: npm, the setup naming screen 3, Codex, the hub, the display, then the cleanup.
    const changes = outcome.calls
      .filter((c) => c.via === 'spawnSync' || hubTask(c, '/End') || hubTask(c, '/Run') || displayAction(c, '/End') || displayAction(c, '/Run'))
      .map((c) => (c.via === 'spawnSync' ? c.args.slice(1, 3).join(' ') : `${c.args[0]} ${c.args[c.args.indexOf('/TN') + 1]}`));
    assert.deepEqual(changes, ['ci --omit=dev', 'autostart install', 'codex install', '/End Stellwerk hub', '/Run Stellwerk hub', '/End Stellwerk display', '/Run Stellwerk display']);
    assert.deepEqual(outcome.releases, ['stellwerk-9.9.9'], 'removed after the display runs');
    assert.ok(outcome.output.indexOf('display started again') < outcome.output.indexOf('Removed'));
  });

  test('a display that stays where it is is not started again, also when --screen names its screen', async () => {
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(DESK) } }, '--screen', '3'), 3);
    setUpOn(await update({ screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(SIDE) } }), 2);
  });

  test('a display that cannot be started again is reported; the hub runs, the previous release stays', async () => {
    const moving = { screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(SIDE) }, releases: [OLD] };
    const failed = (outcome: Outcome, detail: RegExp) => {
      assert.equal(outcome.status, 1, outcome.output);
      assert.match(outcome.output, new RegExp(`Stellwerk 9\\.9\\.9 runs, but the display is not on screen 3 yet\\. ${detail.source}`));
      assert.ok(outcome.calls.some((c) => hubTask(c, '/Run')), 'the hub was started again');
      assert.deepEqual(outcome.releases, [OLD, 'stellwerk-9.9.9']);
      assert.doesNotMatch(outcome.output, /display started again/);
    };
    // Its Edge does not close: not run, which would only open a window where it was.
    const open = await update({ ...moving, display: { endsWithTask: false } }, '--screen', '3');
    failed(open, /Its Edge \(profile .*edge-display\) did not close\. Close it \(Alt\+F4 on the display\), then: schtasks \/Run \/TN "Stellwerk display"/);
    assert.ok(!open.calls.some((c) => displayAction(c, '/Run')));
    // Whether it closed cannot be told.
    const blind = await update({ ...moving, display: { count: 'Get-CimInstance : Zugriff verweigert' } }, '--screen', '3');
    failed(blind, /Whether it closed could not be told: Could not count the display's Edge processes \(Get-CimInstance : Zugriff verweigert\)\. Close it if it is open/);
    assert.ok(!blind.calls.some((c) => displayAction(c, '/Run')));
    // Its task does not run.
    const stuck = await update({ ...moving, display: { starts: false } }, '--screen', '3');
    failed(stuck, /Its task did not run: FEHLER: Die Aufgabe konnte nicht gestartet werden\. Start it: schtasks \/Run \/TN "Stellwerk display"/);
  });

  test("the display's profile reaches the Edge count as it is, with umlauts and spaces in its path", async () => {
    const outcome = await update(
      { screens: [MAIN, SIDE, DESK], tasks: { [DISPLAY_TASK]: displayTaskOn(SIDE) }, localAppData: 'Jörg Müller' },
      '--screen',
      '3',
    );
    setUpOn(outcome, 3, true);
    const counted = outcome.calls.filter((c) => c.asked === 'edge').map((c) => c.task);
    assert.ok(counted.length > 0);
    // The made-up Windows takes values on standard input only as Base64 of UTF-8 and decodes them as such.
    for (const profile of counted) assert.match(profile ?? '', /[\\/]Jörg Müller[\\/]stellwerk[\\/]edge-display$/);
  });
});
