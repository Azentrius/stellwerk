// `stellwerk start | stop | restart` as a user runs them: the real command line in a process of its own,
// with Windows made up by test/support/fake-windows.ts (tasks, the hub as a socket; every program it would
// start is written down, none runs). The order of the tasks, and LibreHardwareMonitor's task ended with
// Stellwerk.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { DISPLAY_TASK, HUB_TASK } from '../src/setup/autostart.ts';
import { hookToken } from '../src/hub/hub.ts';
import { HARDWARE_TASK } from '../src/setup/hardware.ts';
import { stellwerkHooks } from '../src/setup/claude-settings.ts';
import { stellwerkCodexHooks } from '../src/setup/codex-settings.ts';
import { withStellwerkCursorHooks } from '../src/setup/cursor-settings.ts';
import type { Call, FakeWindows } from './support/fake-windows.ts';

const CLI = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const FAKE = pathToFileURL(path.join(import.meta.dirname, 'support', 'fake-windows.ts')).href;

/** Runs `stellwerk <command>` against the made-up Windows; what it printed, its status and the task actions. */
async function control(
  command: 'start' | 'stop' | 'restart' | 'status' | 'setup' | 'teardown' | 'codex' | 'hooks',
  windows: {
    tasks: string[] | Record<string, string>;
    hub?: FakeWindows['hub'];
    hardwareMonitor?: boolean;
    display?: FakeWindows['display'];
    userEnv?: Record<string, string>;
    /** Files to write first, by their path below the test's folder (a function gets that folder). */
    files?: Record<string, string | ((dir: string) => string)>;
    screens?: FakeWindows['screens'];
    elevated?: boolean;
    /** Files to read afterwards, by their path below the test's folder (null: gone). */
    read?: string[];
  },
  ...extra: string[]
): Promise<{ status: number | null; output: string; actions: string[]; tasks: string[]; calls: Call[]; files: Record<string, string | null> }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-control-cli-'));
  try {
    const fake: FakeWindows = {
      screens: windows.screens ?? [],
      elevated: windows.elevated,
      tasks: Array.isArray(windows.tasks) ? Object.fromEntries(windows.tasks.map((name) => [name, '<Task/>'])) : windows.tasks,
      hub: windows.hub,
      display: windows.display,
      userEnv: windows.userEnv,
      calls: path.join(dir, 'calls.jsonl'),
    };
    fs.writeFileSync(fake.calls, '');
    const roaming = path.join(dir, 'roaming');
    fs.mkdirSync(path.join(roaming, 'stellwerk'), { recursive: true });
    fs.writeFileSync(path.join(roaming, 'stellwerk', 'config.json'), JSON.stringify({ hardwareMonitor: windows.hardwareMonitor ?? false }));
    for (const [file, text] of Object.entries(windows.files ?? {})) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), typeof text === 'string' ? text : text(dir));
    }
    const result = await new Promise<{ status: number | null; output: string }>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', FAKE, CLI, command, ...extra], {
        cwd: dir,
        env: {
          ...process.env,
          APPDATA: roaming,
          LOCALAPPDATA: path.join(dir, 'local'),
          USERPROFILE: path.join(dir, 'home'),
          HOME: path.join(dir, 'home'),
          CODEX_HOME: path.join(dir, 'codex'),
          STELLWERK_FAKE_WINDOWS: JSON.stringify(fake),
        },
      });
      let output = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
      const timer = setTimeout(() => child.kill(), 45_000);
      child.on('error', reject);
      child.on('close', (status) => {
        clearTimeout(timer);
        resolve({ status, output });
      });
    });
    const calls = fs
      .readFileSync(fake.calls, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Call);
    const actions = calls
      .filter((c) => c.command === 'schtasks' && (c.args[0] === '/End' || c.args[0] === '/Run'))
      .map((c) => `${c.args[0]} ${c.args[c.args.indexOf('/TN') + 1]}`);
    const tasks = calls.filter((c) => c.command === 'schtasks' && c.args[0] === '/Create').map((c) => c.args[c.args.indexOf('/TN') + 1]!);
    const files = Object.fromEntries(
      (windows.read ?? []).map((file) => [file, fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : null]),
    );
    return { ...result, actions, tasks, calls, files };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const ALL = [HUB_TASK, DISPLAY_TASK, HARDWARE_TASK];

describe('stellwerk start | stop | restart | status', { concurrency: true }, () => {
  test('start runs the hub, waits until it answers, then the display; the hub itself runs LibreHardwareMonitor', async () => {
    const outcome = await control('start', { tasks: ALL, hub: { running: false }, hardwareMonitor: true });
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(outcome.actions, [`/Run ${HUB_TASK}`, `/Run ${DISPLAY_TASK}`]);
    assert.match(outcome.output, /Stellwerk runs on 127\.0\.0\.1:\d+, the display opens, LibreHardwareMonitor starts with the hub\./);
  });

  test('start leaves a hub that runs already, and opens the display', async () => {
    const outcome = await control('start', { tasks: [HUB_TASK, DISPLAY_TASK] });
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(outcome.actions, [`/Run ${DISPLAY_TASK}`]);
  });

  test('stop ends the display, the hub and then LibreHardwareMonitor, in this order', async () => {
    const outcome = await control('stop', { tasks: ALL, hardwareMonitor: true });
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(outcome.actions, [`/End ${DISPLAY_TASK}`, `/End ${HUB_TASK}`, `/End ${HARDWARE_TASK}`]);
    assert.match(outcome.output, /Stellwerk stopped/);
  });

  test('restart stops all, then starts the hub and the display again', async () => {
    const outcome = await control('restart', { tasks: ALL, hardwareMonitor: true });
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(outcome.actions, [`/End ${DISPLAY_TASK}`, `/End ${HUB_TASK}`, `/End ${HARDWARE_TASK}`, `/Run ${HUB_TASK}`, `/Run ${DISPLAY_TASK}`]);
  });

  test('without the hardware monitor set up, its task is left alone; without a display task, only the hub', async () => {
    const outcome = await control('restart', { tasks: [HUB_TASK, HARDWARE_TASK] });
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(outcome.actions, [`/End ${HUB_TASK}`, `/Run ${HUB_TASK}`]);
  });

  test('without the hub task it says how to set Stellwerk up, and changes nothing', async () => {
    const outcome = await control('start', { tasks: [] });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /The task "Stellwerk hub" is missing\. Set Stellwerk up first: stellwerk autostart install/);
    assert.deepEqual(outcome.actions, []);
  });

  test('a hub that does not follow its task stops it with a hint, before the display would start again', async () => {
    const outcome = await control('restart', { tasks: ALL, hub: { endsWithTask: false }, hardwareMonitor: true });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /A hub not started by its task still listens/);
    assert.ok(!outcome.actions.some((a) => a.startsWith('/Run')));
  });

  // ---------- stellwerk status ----------

  const release = (version: string) => `<Task><Exec><Arguments>C:\\Users\\dev\\AppData\\Local\\stellwerk\\releases\\stellwerk-${version}\\dist\\cli.js serve</Arguments></Exec></Task>`;
  const hubLog = (version: string) => `--- 2026-10-26T00:00:00.000Z  Stellwerk ${version}, process 4711\nStellwerk ${version} on http://127.0.0.1:4780\n`;
  /** The secret in the token file, and what the hooks carry: before 0.17.0 the name of a variable, since then a token of their own. */
  const SECRET = 'a'.repeat(64);
  const VARIABLE = '$STELLWERK_TOKEN';
  /** `header`: both ids, only the app's (as up to 0.20.0), or none. */
  const claudeHooks = (header: boolean | 'app', absent: string[] = [], questions = true, token = hookToken(SECRET)) => {
    const headers = { Authorization: `Bearer ${token}`, ...(header ? { 'X-Stellwerk-App-Session': '$CLAUDE_CODE_HOST_SESSION_ID' } : {}), ...(header === true ? { 'X-Stellwerk-T3-Thread': '$T3CODE_THREAD_ID' } : {}) };
    const group = { hooks: [{ type: 'http', url: 'http://127.0.0.1:4780/hooks/claude-code', headers }] };
    const events = Object.keys(stellwerkHooks(4780, token)).filter((event) => !absent.includes(event));
    const own = { matcher: 'AskUserQuestion', hooks: [{ type: 'http', url: 'http://127.0.0.1:4780/hooks/claude-code/question', headers }] };
    return JSON.stringify({ hooks: Object.fromEntries(events.map((event) => [event, event === 'PermissionRequest' && questions ? [group, own] : [group]])) });
  };
  /** The forwarder of this version, as the build made it. */
  const built = () => fs.readFileSync(path.join(import.meta.dirname, '..', 'dist', 'codex', 'hook.js'), 'utf8');
  /** The forwarder's place below the test's folder. */
  const FORWARDER = 'local/stellwerk/codex/hook.mjs';
  /** The same for Cursor's, and its hooks. */
  const CURSOR_FORWARDER = 'local/stellwerk/cursor/hook.mjs';
  const CURSOR_HOOKS = 'home/.cursor/hooks.json';
  const inPlace = (dir: string) => path.join(dir, ...FORWARDER.split('/'));
  /** Codex' hooks as this version sets them up, or as a version before 0.13.1 did, in its own folder. */
  const codexHooks = (version: string | null) => (dir: string) =>
    JSON.stringify({ hooks: stellwerkCodexHooks(version === null ? inPlace(dir) : `C:\\Users\\dev\\AppData\\Local\\stellwerk\\releases\\stellwerk-${version}\\dist\\codex\\hook.js`) });
  /** `codex`: the version whose forwarder lies at its place, or whose own folder the hooks still name. */
  const everything = (versions: { log: string; task: string; codex: string; codexInFolder?: boolean }, header: boolean | 'app' = true) => ({
    tasks: { [HUB_TASK]: release(versions.task), [DISPLAY_TASK]: '<Task/>' },
    files: {
      'local/stellwerk/token': `${SECRET}\n`,
      'local/stellwerk/hub.log': hubLog(versions.log),
      'home/.claude/settings.json': claudeHooks(header),
      'codex/hooks.json': codexHooks(versions.codexInFolder ? versions.codex : null),
      [`local/stellwerk/releases/stellwerk-${versions.task}/dist/codex/hook.js`]: `// the forwarder of ${versions.task}`,
      ...(versions.codexInFolder ? {} : { [FORWARDER]: `// the forwarder of ${versions.codex}` }),
    },
  });

  test('status: all is well when the hub, its task, the display and the hooks agree on one release', async () => {
    const outcome = await control('status', everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' }));
    assert.equal(outcome.status, 0, outcome.output);
    assert.match(outcome.output, /ok {2}Hub: answers on 127\.0\.0\.1:\d+, Stellwerk 9\.9\.9/);
    assert.match(outcome.output, /ok {2}Task "Stellwerk hub": running, starts releases\\stellwerk-9\.9\.9/);
    assert.match(outcome.output, /ok {2}Display: open/);
    assert.match(outcome.output, /ok {2}Claude Code: 16 hooks, with the app's session id/);
    assert.match(outcome.output, /ok {2}Claude Code: the hooks carry their own token, which can only report/);
    assert.match(outcome.output, /ok {2}Codex: 9 hooks run .*[\\/]stellwerk[\\/]codex[\\/]hook\.mjs\. Whether they are allowed only Codex tells \(\/hooks\)/);
    assert.match(outcome.output, /All is well\./);
    assert.deepEqual(outcome.actions, [], 'it changes nothing');
    assert.doesNotMatch(outcome.output, new RegExp(`${SECRET}|${hookToken(SECRET)}`), 'never the token');
  });

  test('status: an old hub, old Codex hooks and hooks without the app id each say what to do, and it ends with 1', async () => {
    const outcome = await control('status', { ...everything({ log: '9.9.8', task: '9.9.9', codex: '9.9.8', codexInFolder: true }, false), display: { running: false } });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}The hub runs 9\.9\.8, its task starts 9\.9\.9: stellwerk restart/);
    assert.match(outcome.output, /!! {2}Codex: the hooks run the forwarder of 9\.9\.8, not .*hook\.mjs\. Run stellwerk codex install\n/);
    assert.match(outcome.output, /!! {2}Claude Code: hooks without the app's session id\. Run stellwerk hooks install/);
    assert.match(outcome.output, /!! {2}Display: closed \(task running\)\. Open it: stellwerk start/);
    assert.match(outcome.output, /4 things need doing/);
    assert.deepEqual(outcome.actions, []);
  });

  test('status: hooks from before 0.21.0 do not name the thread in T3 Code, which is one thing to do', async () => {
    const outcome = await control('status', everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' }, 'app'));
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}Claude Code: the hooks do not name the thread in T3 Code yet, new in 0\.21\.0\. Run stellwerk hooks install/);
    assert.match(outcome.output, /1 thing needs doing/);
  });

  test("status: a forwarder that is missing, or not the one of the hub's version, is named with what to do", async () => {
    const setup = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.8' });
    const other = await control('status', setup);
    assert.equal(other.status, 1, other.output);
    assert.match(other.output, /!! {2}Codex: .*hook\.mjs is not the forwarder of 9\.9\.9\. Run stellwerk codex install from 9\.9\.9/);
    const { [FORWARDER]: _, ...files } = setup.files as Record<string, string | ((dir: string) => string)>;
    const missing = await control('status', { ...setup, files });
    assert.equal(missing.status, 1, missing.output);
    assert.match(missing.output, /!! {2}Codex: the hooks run .*hook\.mjs, which is not there\. Run stellwerk codex install from 9\.9\.9/);
    // The hub is on the version before, this command newer (npm link): this one's forwarder is right as well.
    const back = everything({ log: '0.17.0', task: '0.17.0', codex: '0.17.0' });
    const { [`local/stellwerk/releases/stellwerk-0.17.0/dist/codex/hook.js`]: __, ...without } = back.files as Record<string, string | ((dir: string) => string)>;
    const older = await control('status', { ...back, files: { ...without, [FORWARDER]: built() } });
    assert.equal(older.status, 0, older.output);
    assert.match(older.output, /ok {2}Codex: 9 hooks run/);
    const behind = await control('status', { ...back, files: without });
    assert.match(behind.output, /!! {2}Codex: .*hook\.mjs is not the forwarder of \d+\.\d+\.\d+\. Run stellwerk codex install\n/);
  });

  test("status: Cursor's hooks are said when they are not set up, right, or in need of something", async () => {
    const setup = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' });
    const place = (dir: string) => path.join(dir, ...CURSOR_FORWARDER.split('/'));
    const hooks = (dir: string) => JSON.stringify(withStellwerkCursorHooks({}, place(dir)));
    const ours = fs.readFileSync(path.join(import.meta.dirname, '..', 'dist', 'cursor', 'hook.js'), 'utf8');
    const status = async (files: Record<string, string | ((dir: string) => string)>, of = setup) => (await control('status', { ...of, files: { ...of.files, ...files } })).output;
    const old = everything({ log: '0.21.0', task: '0.21.0', codex: '0.21.0' });
    const half = (dir: string) => JSON.stringify({ version: 1, hooks: { stop: [{ command: `node ${place(dir)}` }] } });
    const elsewhere = () => JSON.stringify(withStellwerkCursorHooks({}, 'D:\\moved\\stellwerk\\cursor\\hook.mjs'));
    const [none, right, other, missing, before, some, moved] = await Promise.all([
      status({}),
      status({ [CURSOR_HOOKS]: hooks, [CURSOR_FORWARDER]: ours }),
      status({ [CURSOR_HOOKS]: hooks, [CURSOR_FORWARDER]: '// another one' }),
      status({ [CURSOR_HOOKS]: hooks }),
      status({ [CURSOR_HOOKS]: hooks, [CURSOR_FORWARDER]: ours }, old),
      status({ [CURSOR_HOOKS]: half, [CURSOR_FORWARDER]: ours }),
      status({ [CURSOR_HOOKS]: elsewhere, [CURSOR_FORWARDER]: ours }),
    ]);
    assert.match(none!, /ok {2}Cursor: no Stellwerk hooks \(stellwerk cursor install, if you use Cursor\)[\s\S]*All is well\./);
    assert.match(right!, /ok {2}Cursor: 4 hooks run .*[\\/]stellwerk[\\/]cursor[\\/]hook\.mjs[\s\S]*All is well\./);
    assert.match(other!, /!! {2}Cursor: .*hook\.mjs is not the forwarder of \d+\.\d+\.\d+\. Run stellwerk cursor install/);
    assert.match(missing!, /!! {2}Cursor: the hooks run .*hook\.mjs, which is not there\. Run stellwerk cursor install/);
    assert.match(before!, /!! {2}Cursor: the hub is 0\.21\.0, which does not know Cursor yet\. Run stellwerk update first/);
    assert.match(some!, /!! {2}Cursor: no hook for beforeSubmitPrompt, afterAgentResponse, sessionEnd\. Run stellwerk cursor install/);
    assert.match(moved!, /!! {2}Cursor: the hooks run another forwarder, not .*hook\.mjs\. Run stellwerk cursor install/);
  });

  test("status: a hub from before 0.17.0 does not know the hooks' own token, so the hub comes first", async () => {
    const setup = everything({ log: '0.16.0', task: '0.16.0', codex: '0.16.0' });
    const files = { ...setup.files, 'home/.claude/settings.json': claudeHooks(true, [], true, VARIABLE) };
    const outcome = await control('status', { ...setup, files, userEnv: { STELLWERK_TOKEN: SECRET } });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}Claude Code: the hub is 0\.16\.0, older than this command \(\d+\.\d+\.\d+\)\. Run stellwerk update first, then stellwerk hooks install/);
    assert.match(outcome.output, /ok {2}Codex: 9 hooks run/, 'its own forwarder is the right one for it');
    assert.match(outcome.output, /1 thing needs doing/);
    const ahead = await control('status', { ...setup, files: { ...files, [FORWARDER]: built() } });
    assert.match(ahead.output, /!! {2}Codex: .*hook\.mjs is not the forwarder of 0\.16\.0\. Run stellwerk codex install from 0\.16\.0/);
  });

  test('status: hooks that take the token from the environment, carry another one, or a variable left over say what to do', async () => {
    const setup = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' });
    const withHooks = (token?: string) => ({ ...setup.files, 'home/.claude/settings.json': claudeHooks(true, [], true, token) });
    const old = await control('status', { ...setup, files: withHooks(VARIABLE), userEnv: { STELLWERK_TOKEN: SECRET } });
    assert.equal(old.status, 1, old.output);
    assert.match(old.output, /!! {2}Claude Code: the hooks take the token from STELLWERK_TOKEN, which every program gets\. Run stellwerk hooks install/);
    assert.match(old.output, /1 thing needs doing/);
    const other = await control('status', { ...setup, files: withHooks(hookToken('b'.repeat(64))) });
    assert.match(other.output, /!! {2}Claude Code: the hooks carry another token than the hub's\. Run stellwerk hooks install/);
    const left = await control('status', { ...setup, userEnv: { STELLWERK_TOKEN: SECRET } });
    assert.match(left.output, /ok {2}Claude Code: the hooks carry their own token/);
    assert.match(left.output, /!! {2}Claude Code: STELLWERK_TOKEN is still set and no longer needed\. Run stellwerk hooks install/);
    const { 'local/stellwerk/token': _, ...files } = setup.files as Record<string, string | ((dir: string) => string)>;
    const none = await control('status', { ...setup, files });
    assert.match(none.output, /!! {2}Claude Code: there is no token yet\. Start the hub once/);
    for (const outcome of [old, other, left, none]) assert.doesNotMatch(outcome.output, /[0-9a-f]{64}/, 'never a token');
  });

  // ---------- stellwerk hooks ----------

  /** No hub runs, and the hooks name its usual port. */
  const hub = { running: false, port: 4780 };

  test('hooks install puts the own token into the hooks and removes the variable every program had; again, nothing changes', async () => {
    const files = { 'local/stellwerk/token': `${SECRET}\n`, 'home/.claude/settings.json': claudeHooks(true, ['StopFailure'], true, VARIABLE) };
    const read = ['home/.claude/settings.json', 'local/stellwerk/token'];
    const outcome = await control('hooks', { tasks: [], hub, files, read, userEnv: { STELLWERK_TOKEN: SECRET } }, 'install', '--yes');
    assert.equal(outcome.status, 0, outcome.output);
    const written = outcome.files['home/.claude/settings.json']!;
    assert.deepEqual(JSON.parse(written).hooks, stellwerkHooks(4780, hookToken(SECRET)));
    assert.doesNotMatch(written, new RegExp(`${SECRET}|STELLWERK_TOKEN`), 'neither the secret nor the variable');
    assert.equal(outcome.files['local/stellwerk/token'], `${SECRET}\n`, 'the secret stays, so the display stays signed in');
    assert.match(outcome.output, /Remove the user environment variable STELLWERK_TOKEN: the hooks carry a token of their own/);
    assert.ok(outcome.calls.some((c) => c.args.includes('unset STELLWERK_TOKEN')));
    assert.match(outcome.output, /"Authorization": "Bearer \(hidden\)"/);
    assert.doesNotMatch(outcome.output, /[0-9a-f]{64}/, 'no token on the screen');

    const again = await control('hooks', { tasks: [], hub, files: { ...files, 'home/.claude/settings.json': written } }, 'install', '--yes');
    assert.match(again.output, /^Nothing to change\.$/m);
    // Only the variable is left: it goes, and the file is not touched.
    const left = await control('hooks', { tasks: [], hub, files: { ...files, 'home/.claude/settings.json': written }, read, userEnv: { STELLWERK_TOKEN: SECRET } }, 'install', '--yes');
    assert.ok(left.calls.some((c) => c.args.includes('unset STELLWERK_TOKEN')));
    assert.equal(left.files['home/.claude/settings.json'], written);
    assert.doesNotMatch(left.output, /Backup/);
  });

  test("hooks install into another file keeps the variable while the user's own settings still need it", async () => {
    const files = { 'local/stellwerk/token': `${SECRET}\n`, 'home/.claude/settings.json': claudeHooks(true, [], true, VARIABLE), 'other/settings.json': '{}' };
    const read = ['other/settings.json', 'home/.claude/settings.json'];
    const outcome = await control('hooks', { tasks: [], hub, files, read, userEnv: { STELLWERK_TOKEN: SECRET } }, 'install', '--yes', '--settings', 'other/settings.json');
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(JSON.parse(outcome.files['other/settings.json']!), { hooks: stellwerkHooks(4780, hookToken(SECRET)) });
    assert.equal(outcome.files['home/.claude/settings.json'], files['home/.claude/settings.json']);
    assert.ok(!outcome.calls.some((c) => c.args.includes('unset STELLWERK_TOKEN')), outcome.output);
  });

  // ---------- stellwerk codex ----------

  const foreign = { hooks: [{ type: 'command', command: 'notify-me.exe', timeout: 5 }] };

  test('codex install puts the forwarder at its place and sets the hooks up; again, there is nothing to change', async () => {
    const read = ['codex/hooks.json', FORWARDER];
    let dir = '';
    const before = (d: string) => {
      dir = d;
      return JSON.stringify({ hooks: { ...(JSON.parse(codexHooks('9.9.8')(d)) as { hooks: object }).hooks, PreToolUse: [foreign] } });
    };
    const first = await control('codex', { tasks: [], files: { 'codex/hooks.json': before }, read }, 'install', '--yes');
    assert.equal(first.status, 0, first.output);
    assert.equal(first.files[FORWARDER], built());
    const { hooks } = JSON.parse(first.files['codex/hooks.json']!) as { hooks: Record<string, unknown> };
    assert.deepEqual(hooks, { PreToolUse: [foreign], ...stellwerkCodexHooks(inPlace(dir)) });
    assert.match(first.output, /The forwarder Codex' hooks run is written, from Stellwerk \d/);
    assert.match(first.output, /Restart the Codex app and allow the new hooks there/);

    const again = await control('codex', { tasks: [], files: { 'codex/hooks.json': codexHooks(null), [FORWARDER]: built() }, read }, 'install', '--yes');
    assert.equal(again.status, 0, again.output);
    assert.match(again.output, /^Nothing to change\.$/m);
  });

  test('codex install from another version replaces only the forwarder: nothing is to be allowed again', async () => {
    let written = '';
    const hooks = (d: string) => (written = `${JSON.stringify(JSON.parse(codexHooks(null)(d)), null, 4)}\r\n`);
    const outcome = await control('codex', { tasks: [], files: { 'codex/hooks.json': hooks, [FORWARDER]: '// an older one' }, read: ['codex/hooks.json', FORWARDER] }, 'install', '--yes');
    assert.equal(outcome.status, 0, outcome.output);
    assert.equal(outcome.files[FORWARDER], built());
    assert.equal(outcome.files['codex/hooks.json'], written, 'the same to the byte');
    assert.match(outcome.output, /The forwarder Codex' hooks run is replaced by the one of Stellwerk \d/);
    assert.match(outcome.output, /Codex' hooks stay as they are, so there is nothing to allow again\./);
    assert.doesNotMatch(outcome.output, /Restart the Codex app|Backup/);
  });

  test("codex uninstall removes its hooks and the forwarder, and leaves someone else's hooks", async () => {
    const hooks = (d: string) => {
      const settings = JSON.parse(codexHooks(null)(d)) as { hooks: Record<string, unknown[]> };
      settings.hooks.Stop!.push(foreign);
      return JSON.stringify(settings);
    };
    const read = ['codex/hooks.json', FORWARDER];
    const outcome = await control('codex', { tasks: [], files: { 'codex/hooks.json': hooks, [FORWARDER]: built() }, read }, 'uninstall', '--yes');
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(JSON.parse(outcome.files['codex/hooks.json']!), { hooks: { Stop: [foreign] } });
    assert.equal(outcome.files[FORWARDER], null);
    // The hooks gone already, the forwarder still there: it goes as well.
    const left = await control('codex', { tasks: [], files: { [FORWARDER]: built() }, read }, 'uninstall', '--yes');
    assert.equal(left.status, 0, left.output);
    assert.equal(left.files[FORWARDER], null);
    const none = await control('codex', { tasks: [] }, 'uninstall', '--yes');
    assert.match(none.output, /^Nothing to change\.$/m);
  });

  test('status: without the hook for questions it says so and what to do', async () => {
    const setup = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' }, true);
    const outcome = await control('status', { ...setup, files: { ...setup.files, 'home/.claude/settings.json': claudeHooks(true, [], false) } });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}Claude Code: no hook for questions yet, so they can be answered only in the app\. Run stellwerk hooks install/);
  });

  test('status: the hook for questions does not stand in for the one for permissions', async () => {
    const setup = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' }, true);
    const settings = JSON.parse(claudeHooks(true)) as { hooks: Record<string, unknown[]> };
    settings.hooks.PermissionRequest!.shift();
    const outcome = await control('status', { ...setup, files: { ...setup.files, 'home/.claude/settings.json': JSON.stringify(settings) } });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}Claude Code: no hook for PermissionRequest yet/);
  });

  test('status: hooks from before a version that added some say which are absent and what to do', async () => {
    const setup = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' }, true);
    const files = { ...setup.files, 'home/.claude/settings.json': claudeHooks(true, ['Interrupt', 'PermissionDenied']) };
    const outcome = await control('status', { ...setup, files });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}Claude Code: no hook for Interrupt, PermissionDenied yet, new in this version\. Run stellwerk hooks install/);
  });

  test('status: missing tasks and hooks, and an older LibreHardwareMonitor that still starts at logon', async () => {
    const outcome = await control('status', {
      tasks: { [HARDWARE_TASK]: '<Task><RegistrationInfo><Description>Starts LibreHardwareMonitor 0.9.5 at logon</Description></RegistrationInfo><Triggers><LogonTrigger/></Triggers></Task>' },
      hardwareMonitor: true,
      hub: { running: false },
    });
    assert.equal(outcome.status, 1, outcome.output);
    assert.match(outcome.output, /!! {2}Hub: does not answer on 127\.0\.0\.1:\d+\. Start it: stellwerk start/);
    assert.match(outcome.output, /!! {2}Task "Stellwerk hub": missing\. Set Stellwerk up: stellwerk autostart install/);
    assert.match(outcome.output, /!! {2}Task "Stellwerk display": missing/);
    assert.match(outcome.output, /LibreHardwareMonitor 0\.9\.5 (answers|does not answer) on port 8085/);
    assert.match(outcome.output, /!! {2}This Stellwerk pins LibreHardwareMonitor \d+\.\d+\.\d+: run stellwerk hardware install as administrator/);
    assert.match(outcome.output, /!! {2}Its task still starts at logon by itself/);
    assert.match(outcome.output, /!! {2}Claude Code: no Stellwerk hooks\. Run stellwerk hooks install/);
    assert.match(outcome.output, /ok {2}Codex: no Stellwerk hooks/);
  });

  // ---------- stellwerk setup ----------

  test('setup sets up the hooks and the logon tasks, names what needs an administrator, starts Stellwerk and says how it stands', async () => {
    const screen = { name: '\\\\.\\DISPLAY2', primary: false, x: 0, y: 1440, width: 1920, height: 720 };
    const main = { name: '\\\\.\\DISPLAY1', primary: true, x: 0, y: 0, width: 3440, height: 1440 };
    const outcome = await control('setup', { tasks: {}, screens: [main, screen], files: { 'codex/.keep': '', 'home/.cursor/.keep': '' } }, '--yes');
    assert.match(outcome.output, /== 1\. Claude Code's hooks/);
    assert.match(outcome.output, /== 3\. Codex' hooks/);
    assert.match(outcome.output, /== 4\. Cursor's hooks/);
    assert.match(outcome.output, /no administrator rights\. In one that has, run:\n {2}stellwerk install[\s\S]*stellwerk hardware install/);
    assert.deepEqual(outcome.tasks.sort(), [DISPLAY_TASK, HUB_TASK], 'the two logon tasks, nothing as administrator');
    assert.ok(outcome.actions.includes(`/Run ${DISPLAY_TASK}`), 'started');
    assert.match(outcome.output, /== 7\. How it stands[\s\S]*ok {2}Claude Code: \d+ hooks, with the app's session id[\s\S]*ok {2}Claude Code: the hooks carry their own token/);
    assert.match(outcome.output, /ok {2}Codex: 9 hooks run .*hook\.mjs/);
    assert.match(outcome.output, /ok {2}Cursor: 4 hooks run .*hook\.mjs/);
  });

  // ---------- stellwerk teardown ----------

  test('teardown stops Stellwerk, removes its tasks and hooks, keeps tokens and folders, and names what needs an administrator', async () => {
    const set = everything({ log: '9.9.9', task: '9.9.9', codex: '9.9.9' });
    const outcome = await control(
      'teardown',
      {
        ...set,
        userEnv: { STELLWERK_TOKEN: SECRET },
        tasks: { ...set.tasks, [HARDWARE_TASK]: '<Task/>' },
        hardwareMonitor: true,
        files: {
          ...set.files,
          'local/stellwerk/github-token': 'github_pat_made_up',
          [CURSOR_FORWARDER]: '// the one in use',
          [CURSOR_HOOKS]: (dir) => JSON.stringify(withStellwerkCursorHooks({}, path.join(dir, ...CURSOR_FORWARDER.split('/')))),
        },
        read: ['home/.claude/settings.json', 'codex/hooks.json', FORWARDER, CURSOR_HOOKS, CURSOR_FORWARDER, 'local/stellwerk/github-token'],
      },
      '--yes',
    );
    assert.equal(outcome.status, 0, outcome.output);
    assert.deepEqual(outcome.actions, [`/End ${DISPLAY_TASK}`, `/End ${HUB_TASK}`, `/End ${HARDWARE_TASK}`], 'stopped first');
    const deleted = outcome.calls.filter((c) => c.command === 'schtasks' && c.args[0] === '/Delete').map((c) => c.args[c.args.indexOf('/TN') + 1]);
    assert.deepEqual(deleted.sort(), [DISPLAY_TASK, HUB_TASK], 'the two logon tasks; the hardware task only as administrator');
    assert.doesNotMatch(outcome.files['home/.claude/settings.json'] ?? '', /hooks\/claude-code/, "Claude Code's hooks gone");
    assert.equal(outcome.files['codex/hooks.json'], null, "Codex' hooks.json held only Stellwerk's hooks");
    assert.equal(outcome.files[FORWARDER], null, 'the forwarder they ran is gone too');
    assert.deepEqual([outcome.files[CURSOR_HOOKS], outcome.files[CURSOR_FORWARDER]], [null, null], "Cursor's as well");
    assert.ok(outcome.calls.some((c) => c.args.includes('unset STELLWERK_TOKEN')), 'the token variable removed');
    assert.equal(outcome.files['local/stellwerk/github-token'], 'github_pat_made_up', 'the GitHub token stays with --yes');
    assert.match(outcome.output, /Kept the GitHub token \(--yes keeps tokens and keys\)\. Remove with:\n {2}stellwerk github remove/);
    assert.match(outcome.output, /no administrator rights\. In one that has, run:\n {2}stellwerk hardware uninstall[\s\S]*\n {2}stellwerk uninstall /);
    assert.match(outcome.output, /Remove-Item -Recurse "[^"]*local[\\/]stellwerk", "[^"]*roaming[\\/]stellwerk"/);
    assert.ok(!outcome.calls.some((c) => c.command === 'netsh'), 'no firewall rule touched without administrator rights');
  });

  test('teardown as administrator removes the firewall rule, and leaves LibreHardwareMonitor alone when it is not set up', async () => {
    const outcome = await control('teardown', { tasks: [], hub: { running: false }, elevated: true, read: ['home/.claude/settings.json'] }, '--yes');
    assert.equal(outcome.status, 0, outcome.output);
    assert.match(outcome.output, /Stellwerk does not run\./);
    assert.match(outcome.output, /There are no Stellwerk tasks/);
    assert.match(outcome.output, /There is none of them\./);
    assert.match(outcome.output, /LibreHardwareMonitor is not set up here\./);
    const rules = outcome.calls.filter((c) => c.command === 'netsh').map((c) => c.args.join(' '));
    assert.equal(rules.length, 1);
    assert.match(rules[0]!, /^advfirewall firewall delete rule name=Stellwerk-block-inbound-\d+$/);
    assert.deepEqual(outcome.actions, []);
    assert.equal(outcome.files['home/.claude/settings.json'], null, 'no settings file written where there was none');
  });
});
