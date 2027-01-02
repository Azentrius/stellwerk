// Stellwerk set up by hand, as on macOS and Linux: the real command line with a home folder of the test. On
// Windows the same runs with a stand-in for Linux (support/fake-posix.ts), except what needs a real shell or
// real permissions.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { HOOK_PATH } from '../src/config.ts';
import { hookToken } from '../src/hub/hub.ts';
import { stellwerkHooks } from '../src/setup/claude-settings.ts';
import { nodeOfCommand, shellQuoted, stellwerkCodexCommands } from '../src/setup/codex-settings.ts';
import { stellwerkCursorCommands } from '../src/setup/cursor-settings.ts';
import { byHand } from '../src/usage.ts';
import { hangUp, machine, type Machine } from './support/machine.ts';

const posix = { posix: true };
const onlyThere = process.platform === 'win32' ? { skip: 'needs a real shell and real permissions' } : {};
const settingsFile = (m: Machine) => path.join(m.env.HOME!, '.claude', 'settings.json');
const hooksFile = (m: Machine) => path.join(m.paths.codexHome, 'hooks.json');
const json = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, any>;
const secretOf = (m: Machine) => fs.readFileSync(m.paths.tokenFile, 'utf8').trim();
/** What only Windows has must not turn up. */
const WINDOWS_WORDS = /only needed on Windows|Task "|schtasks|autostart|LOCALAPPDATA|administrator|\\stellwerk\\releases/;

describe('Stellwerk set up by hand (macOS and Linux)', { concurrency: true }, () => {
  test('before anything is set up, status says what to do and how', async () => {
    await machine(async (m) => {
      const { status, output } = await m.run('status');
      assert.equal(status, 1, output);
      assert.match(output, /!! {2}Hub: does not answer on 127\.0\.0\.1:\d+\. Start it in a terminal that stays open: stellwerk serve/);
      assert.match(output, /ok {2}Network: .*127\.0\.0\.1 only.*without a firewall rule/);
      assert.match(output, /!! {2}Claude Code: no Stellwerk hooks\. Run stellwerk hooks install/);
      assert.match(output, /ok {2}Codex: no Stellwerk hooks/);
      assert.match(output, /2 things need doing/);
      assert.doesNotMatch(output, WINDOWS_WORDS);
    }, posix);
  });

  test('hub, hooks of Claude Code and Codex: set up, all is well, removed again without a trace', async () => {
    await machine(async (m) => {
      const own = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } };
      fs.mkdirSync(path.dirname(settingsFile(m)), { recursive: true });
      fs.writeFileSync(settingsFile(m), `${JSON.stringify(own, null, 2)}\n`);
      const hub = await m.serve();
      assert.ok(hub.output().includes(`Display: open ${m.paths.displayStartFile} in Chrome or Edge`), hub.output());

      const claude = await m.run('hooks', 'install', '--yes');
      assert.equal(claude.status, 0, claude.output);
      const codex = await m.run('codex', 'install', '--yes');
      assert.equal(codex.status, 0, codex.output);
      const secret = secretOf(m);
      for (const { output } of [claude, codex]) assert.ok(!output.includes(secret) && !output.includes(hookToken(secret)), 'no token on the screen');
      const settings = json(settingsFile(m));
      assert.deepEqual(settings.hooks.UserPromptSubmit, stellwerkHooks(m.port, hookToken(secret)).UserPromptSubmit);
      assert.deepEqual(settings.hooks.Stop[0], own.hooks.Stop[0], 'their own hook stays');
      assert.ok(!JSON.stringify(settings).includes(secret), 'never the secret itself');

      const commands = stellwerkCodexCommands(json(hooksFile(m)));
      assert.equal(new Set(commands).size, 1);
      assert.ok(path.isAbsolute(nodeOfCommand(commands[0]!, m.paths.codexForwarderFile) ?? ''), `node with its full path: ${commands[0]}`);

      const now = await m.run('status');
      assert.equal(now.status, 0, now.output);
      assert.match(now.output, /ok {2}Hub: answers on 127\.0\.0\.1:\d+\n/);
      assert.ok(now.output.includes(`Display: its start file is ${m.paths.displayStartFile} (open it in Chrome or Edge)`), now.output);
      assert.match(now.output, /All is well\./);
      assert.doesNotMatch(now.output, WINDOWS_WORDS);

      const header = settings.hooks.UserPromptSubmit[0].hooks[0].headers.Authorization as string;
      const reply = await fetch(`http://127.0.0.1:${m.port}${HOOK_PATH}`, {
        method: 'POST',
        headers: { Authorization: header, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'claude-1', cwd: '/projects/shop', prompt: 'go' }),
      });
      assert.equal(reply.status, 200, 'the hub takes the event with what stands in the settings');

      for (const again of [await m.run('hooks', 'install', '--yes'), await m.run('codex', 'install', '--yes')]) assert.match(again.output, /^Nothing to change\.\n$/);
      assert.equal((await m.run('hooks', 'uninstall', '--yes')).status, 0);
      assert.equal((await m.run('codex', 'uninstall', '--yes')).status, 0);
      assert.deepEqual(json(settingsFile(m)), own);
      assert.ok(!fs.existsSync(hooksFile(m)) && !fs.existsSync(m.paths.codexForwarderFile));
      hangUp(hub.child);
      assert.equal(await hub.ended, 0, hub.output());
    }, posix);
  });

  test("Cursor's hooks: set up next to those of others, its report reaches the hub, removed again without a trace", async () => {
    await machine(async (m) => {
      const file = path.join(m.paths.cursorHome, 'hooks.json');
      const own = { version: 1, hooks: { stop: [{ command: 'say done' }] } };
      fs.mkdirSync(m.paths.cursorHome, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(own));
      const hub = await m.serve();
      const installed = await m.run('cursor', 'install', '--yes');
      assert.equal(installed.status, 0, installed.output);
      assert.match(installed.output, /It decides nothing\.[\s\S]*Backup: [\s\S]*Restart Cursor/);
      const secret = secretOf(m);
      assert.ok(!installed.output.includes(secret) && !installed.output.includes(hookToken(secret)), 'no token on the screen');
      assert.ok(!fs.readFileSync(file, 'utf8').includes(hookToken(secret)), 'nor in the hooks');
      assert.deepEqual(json(file).hooks.stop[0], own.hooks.stop[0], 'their own hook stays');
      const commands = stellwerkCursorCommands(json(file)).map((h) => h.command);
      assert.deepEqual([commands.length, new Set(commands).size], [4, 1]);
      const node = nodeOfCommand(commands[0]!, m.paths.cursorForwarderFile);
      assert.ok(path.isAbsolute(node ?? ''), `node with its full path: ${commands[0]}`);

      // As Cursor runs it: the event on stdin, and nothing comes back.
      const event = { hook_event_name: 'beforeSubmitPrompt', session_id: 'cursor-1', workspace_roots: ['/projects/shop'], prompt: 'go' };
      const ran = spawnSync(node!, [...m.system, m.paths.cursorForwarderFile], { env: { ...m.env, GROK_SESSION_ID: '' }, input: JSON.stringify(event), encoding: 'utf8' });
      assert.deepEqual([ran.status, ran.stdout, ran.stderr], [0, '', '']);

      assert.match((await m.run('status')).output, /ok {2}Cursor: 4 hooks run .*hook\.mjs/);
      assert.match((await m.run('cursor', 'install', '--yes')).output, /^Nothing to change\.\n$/);
      fs.writeFileSync(m.paths.cursorForwarderFile, '// of another version');
      const other = await m.run('status');
      assert.match(other.output, /!! {2}Cursor: .*hook\.mjs is not the forwarder of \d+\.\d+\.\d+\. Run stellwerk cursor install\n/);
      assert.match((await m.run('cursor', 'install', '--yes')).output, /is replaced by the one of Stellwerk/);

      hangUp(hub.child);
      assert.equal(await hub.ended, 0, hub.output());
      assert.match(fs.readFileSync(m.paths.sessionsFile, 'utf8'), /"id":"cursor-1","provider":"cursor","cwd":"\/projects\/shop"/);
      assert.equal((await m.run('cursor', 'uninstall', '--yes')).status, 0);
      assert.deepEqual(json(file), own);
      assert.ok(!fs.existsSync(path.dirname(m.paths.cursorForwarderFile)));
      assert.match((await m.run('cursor', 'uninstall', '--yes')).output, /^Nothing to change\.\n$/);
    }, posix);
  });

  test("Cursor's hooks in a form Stellwerk does not know stay as they are", async () => {
    await machine(async (m) => {
      const file = path.join(m.paths.cursorHome, 'hooks.json');
      fs.mkdirSync(m.paths.cursorHome, { recursive: true });
      for (const text of ['{"version": 2, "hooks": {}}', '{"hooks": [', '[]']) {
        fs.writeFileSync(file, text);
        const outcome = await m.run('cursor', 'install', '--yes');
        assert.equal(outcome.status, 1, outcome.output);
        assert.match(outcome.output, /Cursor's hooks could not be read \(.*hooks\.json\): /);
        assert.equal(fs.readFileSync(file, 'utf8'), text);
        assert.ok(!fs.existsSync(m.paths.cursorForwarderFile), 'and no forwarder is left behind');
      }
      assert.match((await m.run('status')).output, /!! {2}Cursor: Cursor's hooks could not be read/);
    }, posix);
  });

  test("Codex' hook runs through a shell, from a folder with a space, a quote and a dollar in its path", onlyThere, async () => {
    await machine(async (m) => {
      fs.writeFileSync(m.paths.configFile, JSON.stringify({ port: m.port, debugRawLog: true }));
      const hub = await m.serve();
      assert.equal((await m.run('codex', 'install', '--yes')).status, 0);
      const [command] = stellwerkCodexCommands(json(hooksFile(m)));
      // As an app started from the Dock or a menu has it: no node on the PATH.
      const env = { ...m.env, PATH: '/usr/bin:/bin' };
      const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'codex-1', cwd: m.dir, prompt: 'go', transcript_path: null, permission_mode: 'default' });
      const ran = spawnSync('/bin/sh', ['-c', command!], { env, input, encoding: 'utf8', timeout: 20_000 });
      assert.equal(ran.status, 0, `${ran.stdout}${ran.stderr}`);
      assert.equal(ran.stderr, '');
      assert.match(fs.readFileSync(m.paths.rawLogFile, 'utf8'), /codex-1/, `the hub got it: ${hub.output()}`);
      hangUp(hub.child);
      assert.equal(await hub.ended, 0);
    }, posix);
  });

  test("the node Codex' hooks name stays as long as it runs; once it is gone, status and install say so", async () => {
    await machine(async (m) => {
      const other = path.join(m.dir, 'other node');
      // Only whether it can be run is looked at, so any program will do.
      fs.writeFileSync(other, '#!/bin/sh\n', { mode: 0o755 });
      await m.run('codex', 'install', '--yes');
      const [first] = stellwerkCodexCommands(json(hooksFile(m)));
      const own = shellQuoted(nodeOfCommand(first!, m.paths.codexForwarderFile)!);
      const renamed = fs.readFileSync(hooksFile(m), 'utf8').replaceAll(JSON.stringify(own).slice(1, -1), JSON.stringify(shellQuoted(other)).slice(1, -1));
      fs.writeFileSync(hooksFile(m), renamed);
      assert.equal(nodeOfCommand(stellwerkCodexCommands(json(hooksFile(m)))[0]!, m.paths.codexForwarderFile), other);

      assert.match((await m.run('codex', 'install', '--yes')).output, /^Nothing to change\.\n$/, 'another node that runs: nothing to allow again');
      assert.match((await m.run('status')).output, /ok {2}Codex: 9 hooks run /);
      fs.rmSync(other);
      const gone = await m.run('status');
      assert.ok(gone.output.includes(`!!  Codex: the hooks run with ${other}, which is not there any more. Run stellwerk codex install`), gone.output);
      assert.match((await m.run('codex', 'install', '--yes')).output, /allow the new hooks/);
      assert.equal(stellwerkCodexCommands(json(hooksFile(m)))[0], first);
    }, posix);
  });

  test("status warns when Claude Code's sandbox could keep the hooks from the hub", async () => {
    await machine(async (m) => {
      await m.run('hooks', 'install', '--yes');
      const settings = json(settingsFile(m));
      const withSandbox = (sandbox: unknown) => fs.writeFileSync(settingsFile(m), JSON.stringify({ ...settings, sandbox }));
      withSandbox({ enabled: true });
      assert.match((await m.run('status')).output, /!! {2}Claude Code: its sandbox is on .* Add "127\.0\.0\.1" to sandbox\.network\.allowedDomains/);
      withSandbox({ enabled: true, network: { allowedDomains: ['127.0.0.1'] } });
      assert.doesNotMatch((await m.run('status')).output, /sandbox/);
    }, posix);
  });

  test('settings other users may read are named, and stay as they are', onlyThere, async () => {
    await machine(async (m) => {
      fs.mkdirSync(path.dirname(settingsFile(m)), { recursive: true });
      fs.writeFileSync(settingsFile(m), '{}\n');
      fs.chmodSync(settingsFile(m), 0o644);
      const open = await m.run('hooks', 'install', '--yes');
      assert.ok(open.output.includes(`chmod 600 ${shellQuoted(settingsFile(m))}`), open.output);
      assert.equal(fs.statSync(settingsFile(m)).mode & 0o777, 0o644);
      fs.rmSync(settingsFile(m));
      assert.doesNotMatch((await m.run('hooks', 'install', '--yes')).output, /chmod/, 'a new file is the user\'s alone');
      assert.equal(fs.statSync(settingsFile(m)).mode & 0o777, 0o600);
    }, posix);
  });

  test('what is for Windows only so far says the way by hand, and changes nothing', async () => {
    await machine(async (m) => {
      const ways: Array<[command: string[], says: RegExp]> = [
        [['setup', '--yes'], /stellwerk hooks install[\s\S]*stellwerk serve/],
        [['start'], /by hand: stellwerk serve/],
        [['stop'], /Ctrl\+C/],
        [['restart'], /Ctrl\+C and start it again with stellwerk serve/],
        [['autostart', 'install', '--yes'], /no start at logon on macOS and Linux yet/],
        [['update', 'stellwerk-9.9.9.zip', '--yes'], /npm ci --omit=dev/],
        [['teardown', '--yes'], /stellwerk hooks uninstall/],
        [['install'], /firewall rule is for Windows/],
        [['uninstall'], /firewall rule is for Windows/],
        [['hardware', 'install', '--yes'], /on Windows only so far/],
      ];
      for (const [command, says] of ways) assert.match(byHand(command[0], m.paths) ?? '', says, command.join(' '));
      const removal = byHand('teardown', m.paths)!;
      assert.ok(removal.includes(`rm -r ${shellQuoted(path.dirname(m.paths.tokenFile))}`), removal);
      for (const command of ['serve', 'status', 'hooks', 'codex', 'github', 'kuma', 'calendar', 'raw-log', undefined]) assert.equal(byHand(command, m.paths), null, `${command} is there`);
      // The command line itself, for one that would set much up and one that takes more words.
      for (const command of [['setup', '--yes'], ['autostart', 'install', '--yes']]) {
        assert.deepEqual(await m.run(...command), { status: 1, output: `${byHand(command[0], m.paths)}\n` });
      }
      assert.deepEqual(fs.readdirSync(m.dir).filter((name) => !name.startsWith('xdg')), process.platform === 'darwin' ? ['home'] : [], 'nothing written');
    }, posix);
  });

  test('the help names the commands of this system and where its files are', async () => {
    await machine(async (m) => {
      const { status, output } = await m.run('--help');
      assert.equal(status, 0);
      assert.ok(output.includes(m.paths.displayStartFile) && output.includes(m.paths.configFile), output);
      assert.doesNotMatch(output, /%(LOCAL)?APPDATA%|Task Scheduler|as administrator|^ {2}stellwerk (setup|update|start|install)\b/m);
      assert.match(output, /Only on Windows so far: setup,/);
    }, posix);
  });

  test('hardwareMonitor in a configuration taken over from Windows does not keep the hub from starting', async () => {
    await machine(async (m) => {
      fs.writeFileSync(m.paths.configFile, JSON.stringify({ port: m.port, hardwareMonitor: true }));
      const hub = await m.serve();
      assert.match(hub.output(), /hardwareMonitor is set, but the hardware values come on Windows only so far/);
      hangUp(hub.child);
      assert.equal(await hub.ended, 0, hub.output());
    }, posix);
  });
});
