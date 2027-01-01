// Codex: its hook events in the board's shape, Stellwerk's entries in its hooks.json, the forwarder that
// passes events to the hub, and what the hub reads from its transcripts.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { CODEX_HOOK_PATH, CODEX_PERMISSION_TIMEOUT_S, defaultPaths, loadConfig, stellwerkFolders } from '../src/config.ts';
import { ANSWER_MARGIN_MS, STATUS_TIMEOUT_MS, forwardEvent, forwarderFolders, forwarderSettings, timeoutFor } from '../src/codex/hook.ts';
import { hookToken } from '../src/hub/hub.ts';
import { readToken } from '../src/token.ts';
import { parseCodexInput } from '../src/hub/codex-input.ts';
import { CODEX_STATE_CHECK_MS, CodexProjects, parseCodexState, projectOf } from '../src/hub/codex-projects.ts';
import {
  ContextReader,
  codexNameOfLine,
  codexReviewerOfLine,
  codexSessionIndex,
  codexUsageOfLine,
  plainPath,
} from '../src/hub/context.ts';
import {
  forwarderCommand,
  lastingNode,
  nodeOfCommand,
  shellQuoted,
  forwarderState,
  isStellwerkCodexHandler,
  removeForwarder,
  stellwerkCodexHooks,
  withStellwerkCodexHooks,
  withoutStellwerkCodexHooks,
  writeForwarder,
} from '../src/setup/codex-settings.ts';

const TRANSCRIPT = 'C:\\Users\\dev\\.codex\\sessions\\2026\\10\\18\\rollout-x.jsonl';

describe('Codex hook events', () => {
  test('come in the shape the board knows; an interrupt stays one, with model and mode', () => {
    const request = parseCodexInput({
      hook_event_name: 'PermissionRequest',
      session_id: 's',
      cwd: 'C:\\p',
      transcript_path: TRANSCRIPT,
      turn_id: 't',
      model: 'gpt-6-astra',
      permission_mode: 'default',
      tool_name: 'Bash',
      tool_input: { command: 'git fetch', description: 'why' },
    });
    assert.ok(request.ok);
    assert.deepEqual(request.event, {
      hook_event_name: 'PermissionRequest',
      session_id: 's',
      cwd: 'C:\\p',
      transcript_path: TRANSCRIPT,
      model: 'gpt-6-astra',
      permission_mode: 'default',
      tool_name: 'Bash',
      tool_input: { command: 'git fetch', description: 'why' },
    });
    assert.equal(request.helper, false);
    const interrupt = parseCodexInput({ hook_event_name: 'Interrupt', session_id: 's', transcript_path: TRANSCRIPT, model: 'gpt-6-astra', permission_mode: 'default' });
    assert.ok(interrupt.ok);
    assert.equal(interrupt.event.hook_event_name, 'Interrupt');
    assert.deepEqual([interrupt.event.model, interrupt.event.permission_mode], ['gpt-6-astra', 'default']);
  });

  test("the app's helper sessions have no transcript; unknown events still count as signs of life", () => {
    for (const transcript of [null, undefined, '']) {
      const parsed = parseCodexInput({ hook_event_name: 'UserPromptSubmit', session_id: 'h', transcript_path: transcript, prompt: 'x' });
      assert.ok(parsed.ok);
      assert.equal(parsed.helper, true, String(transcript));
    }
    const other = parseCodexInput({ hook_event_name: 'PreCompact', session_id: 's', transcript_path: TRANSCRIPT });
    assert.ok(other.ok);
    assert.ok('other' in other.event);
    assert.equal(parseCodexInput({ hook_event_name: 'Stop' }).ok, false, 'no session');
    assert.equal(parseCodexInput({ hook_event_name: 'PermissionRequest', session_id: 's' }).ok, false, 'no tool');
  });
});

describe("Stellwerk's entries in Codex' hooks.json", () => {
  const script = 'C:\\Users\\dev\\AppData\\Local\\stellwerk\\codex\\hook.mjs';
  /** Where versions before 0.13.1 had it: in their own folder. */
  const earlier = 'C:\\Users\\dev\\AppData\\Local\\stellwerk\\releases\\stellwerk-0.13.0\\dist\\codex\\hook.js';

  test('run the forwarder for each event; the permission request may take the hold time', () => {
    const hooks = stellwerkCodexHooks(script);
    assert.deepEqual(Object.keys(hooks), ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Stop', 'Interrupt', 'SubagentStart', 'SubagentStop', 'SessionEnd']);
    assert.deepEqual(hooks.PermissionRequest, [{ hooks: [{ type: 'command', command: `node ${script}`, timeout: CODEX_PERMISSION_TIMEOUT_S }] }]);
    assert.equal((hooks.SessionEnd![0]!.hooks![0] as { timeout: number }).timeout, 3, 'Codex allows at most 3 s');
    assert.equal(forwarderCommand('C:\\Users\\Jo Doe\\stellwerk\\codex\\hook.mjs'), 'node "C:\\Users\\Jo Doe\\stellwerk\\codex\\hook.mjs"');
  });

  test('on macOS and Linux node has its full path, and a shell gets both words whole', () => {
    const mac = '/Users/jo/Library/Application Support/stellwerk/codex/hook.mjs';
    assert.equal(forwarderCommand(mac, '/usr/local/bin/node'), `/usr/local/bin/node '${mac}'`);
    assert.equal(shellQuoted("/home/o'neil/$(x) `y`"), "'/home/o'\\''neil/$(x) `y`'");
    assert.equal(shellQuoted(''), "''");
    for (const script of [mac, "/home/o'neil/stellwerk/codex/hook.mjs", '/home/jo/.local/state/stellwerk/codex/hook.mjs']) {
      for (const node of ['/usr/bin/node', "/opt/no de's/bin/node"].map((file) => path.resolve(file))) {
        const command = forwarderCommand(script, node);
        assert.equal(nodeOfCommand(command, script), node, command);
        assert.equal(nodeOfCommand(command, '/elsewhere/stellwerk/codex/hook.mjs'), null, 'another forwarder');
        assert.equal(nodeOfCommand(`${command} --x`, script), null);
        assert.equal(isStellwerkCodexHandler({ type: 'command', command }), true, command);
        const added = withStellwerkCodexHooks({}, script, node);
        assert.deepEqual(withStellwerkCodexHooks(added, script, node), added);
        assert.deepEqual(withoutStellwerkCodexHooks(added), {});
      }
      assert.equal(nodeOfCommand(`node ${shellQuoted(script)}`, script), null, 'node from the PATH');
      assert.equal(nodeOfCommand(`rm -r x; /usr/bin/node ${shellQuoted(script)}`, script), null, 'more than the one program');
    }
  });

  test("Homebrew's node is named by the link that outlasts an upgrade, any other as it is", () => {
    const cellar = '/opt/homebrew/Cellar/node@24/24.9.0/bin/node';
    const links: Record<string, string> = { '/opt/homebrew/opt/node@24/bin/node': cellar };
    const real = (file: string) => links[file] ?? file;
    assert.equal(lastingNode(cellar, real), '/opt/homebrew/opt/node@24/bin/node');
    assert.equal(lastingNode(cellar, (file) => file), cellar, 'a link to another version');
    assert.equal(lastingNode(cellar, () => { throw new Error('ENOENT'); }), cellar, 'no such link');
    for (const node of ['/usr/bin/node', '/home/jo/.nvm/versions/node/v24.9.0/bin/node']) assert.equal(lastingNode(node, real), node);
  });

  test('are added next to foreign hooks and removed exactly, from any folder', () => {
    const foreign = { type: 'command', command: 'python audit.py' };
    const settings = { hooks: { Stop: [{ hooks: [foreign] }] }, other: true };
    const added = withStellwerkCodexHooks(settings, script);
    assert.deepEqual((added.hooks as Record<string, unknown[]>).Stop![0], { hooks: [foreign] });
    assert.equal((added.hooks as Record<string, unknown[]>).Stop!.length, 2);
    assert.deepEqual(withoutStellwerkCodexHooks(added), settings);
    const moved = withStellwerkCodexHooks(settings, 'D:\\elsewhere\\stellwerk\\dist\\codex\\hook.js');
    assert.deepEqual(withoutStellwerkCodexHooks(moved), settings, 'found by its file name');
    assert.deepEqual(withStellwerkCodexHooks(withStellwerkCodexHooks(settings, earlier), script), added, 'those of a version before go');
    assert.deepEqual(withoutStellwerkCodexHooks(withStellwerkCodexHooks({}, script)), {});
    assert.equal(isStellwerkCodexHandler(foreign), false);
    assert.equal(isStellwerkCodexHandler({ type: 'command', command: 'node "C:\\a b\\dist\\codex\\hook.js"' }), true);
    assert.equal(isStellwerkCodexHandler({ type: 'command', command: 'node "C:\\a b\\stellwerk\\codex\\hook.mjs"' }), true);
    assert.equal(isStellwerkCodexHandler({ type: 'command', command: 'node C:\\other\\codex\\hook.mjs' }), false);
  });

  test('that are right already stay as they are, also where they stand among others', () => {
    const added = withStellwerkCodexHooks({}, script);
    // Someone else's hook came after ours: moving ours behind it would have Codex ask for both again.
    const hooks = added.hooks as Record<string, unknown[]>;
    hooks.Stop!.push({ hooks: [{ type: 'command', command: 'python audit.py' }] });
    hooks.PreToolUse = [{ hooks: [{ type: 'command', command: 'python audit.py' }] }];
    assert.deepEqual(withStellwerkCodexHooks(added, script), added);
    // One missing, one too many or one changed: all are set again.
    const spoiled: Array<(hooks: Record<string, any[]>) => void> = [
      (h) => delete h.SessionEnd,
      (h) => h.Stop!.push(structuredClone(h.Stop![0])),
      (h) => (h.PreToolUse = [structuredClone(h.Stop![0])]),
      (h) => (h.PermissionRequest![0].hooks[0].timeout = 5),
      (h) => (h.Stop![0].matcher = 'x'),
    ];
    for (const spoil of spoiled) {
      const settings = structuredClone(added);
      spoil(settings.hooks as Record<string, any[]>);
      const again = withStellwerkCodexHooks(settings, script);
      assert.deepEqual(withoutStellwerkCodexHooks(again), withoutStellwerkCodexHooks(settings));
      for (const [event, groups] of Object.entries(stellwerkCodexHooks(script))) {
        assert.deepEqual((again.hooks as Record<string, unknown[]>)[event]!.slice(-1), groups, `${event} after ${spoil}`);
      }
    }
  });
});

describe("the forwarder's place", () => {
  test('gets it whole, tells it from another version, and is left empty again', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-forwarder-'));
    try {
      const source = path.join(dir, 'source.js');
      const file = path.join(dir, 'codex', 'hook.mjs');
      fs.writeFileSync(source, '// one');
      assert.equal(forwarderState(file, source), 'missing');
      writeForwarder(file, source);
      assert.equal(forwarderState(file, source), 'same');
      fs.writeFileSync(source, '// two');
      assert.equal(forwarderState(file, source), 'other');
      writeForwarder(file, source);
      assert.equal(fs.readFileSync(file, 'utf8'), '// two');
      assert.deepEqual(fs.readdirSync(path.dirname(file)), ['hook.mjs'], 'nothing left over');
      assert.throws(() => writeForwarder(file, path.join(dir, 'gone.js')), /ENOENT/);
      assert.equal(fs.readFileSync(file, 'utf8'), '// two', 'the one there stays');
      assert.equal(removeForwarder(file), true);
      assert.equal(fs.existsSync(path.dirname(file)), false);
      assert.equal(removeForwarder(file), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the forwarder', () => {
  async function fakeHub(answer: (req: http.IncomingMessage, body: string) => { status: number; body?: string; delayMs?: number }) {
    const seen: Array<{ url: string; auth: string | undefined; type: string | undefined; body: string }> = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c));
      req.on('end', () => {
        seen.push({ url: req.url ?? '', auth: req.headers.authorization, type: req.headers['content-type'], body });
        const a = answer(req, body);
        setTimeout(() => {
          res.writeHead(a.status);
          res.end(a.body ?? '');
        }, a.delayMs ?? 0);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { port: (server.address() as AddressInfo).port, seen, close: () => new Promise<void>((r) => server.close(() => r())) };
  }

  test('posts the event to the Codex endpoint with the token and passes the answer on', async () => {
    const hub = await fakeHub(() => ({ status: 200, body: '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}\n' }));
    const input = '{"hook_event_name":"PermissionRequest","session_id":"s"}';
    const answer = await forwardEvent(input, { port: hub.port, token: 't0k', timeoutMs: 2000 });
    assert.equal(answer, '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}');
    assert.deepEqual(hub.seen, [{ url: CODEX_HOOK_PATH, auth: 'Bearer t0k', type: 'application/json', body: input }]);
    await hub.close();
  });

  test('anything but a 200 in time is no answer, and no hub ends it at once', async () => {
    const refused = await fakeHub(() => ({ status: 401 }));
    assert.equal(await forwardEvent('{}', { port: refused.port, token: 't', timeoutMs: 2000 }), '');
    await refused.close();
    const slow = await fakeHub(() => ({ status: 200, body: 'late', delayMs: 1000 }));
    const started = Date.now();
    assert.equal(await forwardEvent('{}', { port: slow.port, token: 't', timeoutMs: 100 }), '');
    assert.ok(Date.now() - started < 900);
    await slow.close();
    const gone = await fakeHub(() => ({ status: 200 }));
    const port = gone.port;
    await gone.close();
    const at = Date.now();
    assert.equal(await forwardEvent('{}', { port, token: 't', timeoutMs: 5000 }), '');
    assert.ok(Date.now() - at < 2000, 'connection refused, no waiting');
  });

  test('waits the hold time only for a permission request', () => {
    assert.equal(timeoutFor('{"hook_event_name": "PermissionRequest"}', 30), 30_000 + ANSWER_MARGIN_MS);
    assert.equal(timeoutFor('{"hook_event_name":"Stop"}', 30), STATUS_TIMEOUT_MS);
    assert.ok(30 * 1000 + ANSWER_MARGIN_MS < CODEX_PERMISSION_TIMEOUT_S * 1000, 'the forwarder ends before Codex gives up');
  });

  /** A home folder and what names the folders in it on each system, with a token and maybe a config.json. */
  function machine(token: string | null, config: string | null) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-forwarder-'));
    const env = {
      HOME: dir,
      USERPROFILE: dir,
      APPDATA: path.join(dir, 'roaming'),
      LOCALAPPDATA: path.join(dir, 'local'),
      XDG_CONFIG_HOME: path.join(dir, 'config'),
      XDG_STATE_HOME: path.join(dir, 'state'),
    };
    const paths = defaultPaths(env, dir);
    for (const file of [paths.tokenFile, paths.configFile]) fs.mkdirSync(path.dirname(file), { recursive: true });
    if (token !== null) fs.writeFileSync(paths.tokenFile, `${token}\n`);
    if (config !== null) fs.writeFileSync(paths.configFile, config);
    return { dir, env, paths, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }
  const TOKEN = 'ab'.repeat(32);

  test('looks for them where the hub keeps them, on every system', () => {
    const home = path.resolve('/home/u');
    const set = { APPDATA: path.resolve('/a'), LOCALAPPDATA: path.resolve('/l'), XDG_CONFIG_HOME: path.resolve('/c'), XDG_STATE_HOME: path.resolve('/s') };
    const empty = { APPDATA: '', LOCALAPPDATA: '', XDG_CONFIG_HOME: '', XDG_STATE_HOME: '' };
    for (const platform of ['win32', 'darwin', 'linux', 'freebsd'] as const) {
      for (const env of [{}, set, empty, { ...set, XDG_CONFIG_HOME: 'relative', XDG_STATE_HOME: './relative' }]) {
        assert.deepEqual(forwarderFolders(env, home, platform), stellwerkFolders(env, home, platform), `${platform} ${JSON.stringify(env)}`);
      }
    }
  });

  test('reads the token, the port and the hold time as the hub does', () => {
    const configs = [null, '', '{}', '\uFEFF{"port": 5000}', '{"codexHoldSeconds": 10}', '{"port": 1024, "codexHoldSeconds": 35, "sound": true}', '{"port": 65535}'];
    for (const config of configs) {
      const m = machine(TOKEN, config);
      const { port, codexHoldSeconds } = loadConfig(m.paths.configFile);
      assert.deepEqual(forwarderSettings(m.env, m.dir), { token: hookToken(readToken(m.paths.tokenFile)!), port, holdSeconds: codexHoldSeconds }, String(config));
      m.remove();
    }
    // What the hub would not start with is no setting here either.
    for (const config of ['{', 'null', '{"port": 80}', '{"port": 65536}', '{"port": "4780"}', '{"port": 4780.5}', '{"codexHoldSeconds": 9}', '{"codexHoldSeconds": 36}']) {
      const m = machine(TOKEN, config);
      assert.throws(() => loadConfig(m.paths.configFile), config);
      assert.throws(() => forwarderSettings(m.env, m.dir), config);
      m.remove();
    }
    for (const token of [null, '', 'AB'.repeat(32), 'ab'.repeat(31)]) {
      const m = machine(token, null);
      assert.equal(forwarderSettings(m.env, m.dir), null, String(token));
      m.remove();
    }
  });

  test('runs alone at its place, whatever lies in the folders above', async () => {
    const source = path.join(import.meta.dirname, '..', 'src', 'codex', 'hook.ts');
    const imports = [...fs.readFileSync(source, 'utf8').matchAll(/^\s*(?:import|export)\b.*?\bfrom '([^']+)'|\bimport\(/gm)].map((m) => m[1]);
    assert.ok(imports.length > 0 && imports.every((from) => from?.startsWith('node:')), `only Node's own modules: ${imports}`);

    const hub = await fakeHub(() => ({ status: 200, body: '{"decision":"made up"}' }));
    const m = machine(TOKEN, JSON.stringify({ port: hub.port }));
    // A package.json above that makes every .js a CommonJS module, as "npm init" in the user's folder does.
    fs.writeFileSync(path.join(m.dir, 'package.json'), '{"type":"commonjs"}');
    // .mts: Node takes its types away, as the build does for the .mjs, and treats both as ES modules.
    const file = m.paths.codexForwarderFile.replace(/\.mjs$/, '.mts');
    assert.notEqual(file, m.paths.codexForwarderFile);
    writeForwarder(file, source);
    const run = (input: string, script = file) =>
      new Promise<{ status: number | null; output: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [script], { env: { ...process.env, ...m.env }, cwd: m.dir });
        let output = '';
        for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, output }));
        child.stdin.end(input);
      });
    try {
      const input = '{"hook_event_name":"PermissionRequest","session_id":"s"}';
      assert.deepEqual(await run(input), { status: 0, output: '{"decision":"made up"}' });
      assert.deepEqual(hub.seen, [{ url: CODEX_HOOK_PATH, auth: `Bearer ${hookToken(TOKEN)}`, type: 'application/json', body: input }]);
      // Reached through a linked folder (a profile that was moved, /var on macOS): Node names the file by its real path.
      const linked = path.join(m.dir, 'linked');
      fs.symlinkSync(path.dirname(file), linked, 'junction');
      assert.deepEqual(await run(input, path.join(linked, path.basename(file))), { status: 0, output: '{"decision":"made up"}' }, 'through a linked folder');
      assert.equal(hub.seen.length, 2);
      fs.rmSync(m.paths.tokenFile);
      assert.deepEqual(await run(input), { status: 0, output: '' }, 'without a token it ends without a word');
      assert.equal(hub.seen.length, 2);
    } finally {
      await hub.close();
      m.remove();
    }
  });
});

describe('Codex transcripts', () => {
  const tokenCount = (total: number, window: number) =>
    JSON.stringify({ timestamp: 'x', type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 1, total_tokens: total }, model_context_window: window }, rate_limits: { primary: { used_percent: 43 } } } });

  test('token_count gives the context with its window; turn_context says who approves', () => {
    assert.deepEqual(codexUsageOfLine(tokenCount(182_031, 258_400)), { used: 182_031, size: 258_400 });
    assert.equal(codexUsageOfLine(tokenCount(10, 0)), null, 'no window');
    assert.equal(codexUsageOfLine('{"type":"response_item","payload":{"type":"message"}}'), null);
    assert.equal(codexReviewerOfLine(JSON.stringify({ type: 'turn_context', payload: { approvals_reviewer: 'auto_review' } })), 'auto_review');
    assert.equal(codexReviewerOfLine('{"type":"event_msg","payload":{"type":"turn_context"}}'), null);
    assert.equal(plainPath('\\\\?\\C:\\Users\\dev\\x.jsonl'), 'C:\\Users\\dev\\x.jsonl');
    assert.equal(plainPath('C:\\x.jsonl'), 'C:\\x.jsonl');
  });

  test("a session's name is the newest one in Codex' session index", async () => {
    const id = '01a14189-2c7f-7903-8308-7a024fe537df';
    const named = (threadId: string, name: unknown) => JSON.stringify({ id: threadId, thread_name: name, updated_at: '2026-10-18T03:22:47Z' });
    assert.equal(codexNameOfLine(named(id, '  Planning\n& Concept '), id), 'Planning & Concept');
    assert.equal(codexNameOfLine(named('other', 'Planning'), id), null);
    assert.equal(codexNameOfLine(named(id, 42), id), null);
    assert.equal(codexNameOfLine(named(id, '   '), id), null);
    assert.equal(codexNameOfLine(named(id, 'x'.repeat(500)), id)?.length, 200);

    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-codex-n-'));
    const codexRoot = path.join(home, 'sessions');
    fs.mkdirSync(codexRoot);
    const file = path.join(codexRoot, 'rollout.jsonl');
    fs.writeFileSync(file, `${tokenCount(100_000, 258_400)}\n`);
    const index = codexSessionIndex(home);
    fs.writeFileSync(index, [named(id, 'Planing'), named('other', 'Something else'), named(id, 'Planning & Concept'), named('third', 'Last')].join('\n') + '\n');
    const names: string[] = [];
    const reader = new ContextReader({ root: path.join(home, 'claude'), codexRoot, codexIndex: index, onUsage: () => {}, onName: (s, n) => names.push(`${s}: ${n}`) });
    await reader.read(id, file, 'codex');
    await reader.read('unnamed', file, 'codex');
    await reader.read(id, file, 'claude');
    assert.deepEqual(names, [`${id}: Planning & Concept`], 'the renamed one, only for Codex, only when named');
    reader.stop();
  });

  test("a session's project is the one the Codex app files the chat under", () => {
    const state = JSON.stringify({
      'electron-persisted-atom-state': { drafts: 'a secret draft' },
      'local-projects': {
        p1: { id: 'p1', name: 'Lautwerk - Codex', rootPaths: ['C:\\Projekte\\OpenAuto AI'] },
        p2: { id: 'p2', name: 'Custarium - Codex', rootPaths: ['C:\\Projekte\\Custarium'] },
        p3: { id: 'p3', name: 'Custarium - ChatGPT', rootPaths: ['C:\\Projekte\\Custarium'] },
      },
      'thread-project-assignments': { t1: { projectKind: 'local', projectId: 'p1' }, t2: { projectKind: 'local', projectId: 'p3' }, t9: { projectId: 'gone' } },
      'projectless-thread-ids': ['t3'],
    });
    const projects = parseCodexState(state)!;
    assert.equal(projectOf(projects, 't1', 'C:\\Projekte\\OpenAuto AI'), 'Lautwerk - Codex', 'assigned, the folder has another name');
    assert.equal(projectOf(projects, 't2', 'C:\\Projekte\\Custarium'), 'Custarium - ChatGPT', 'assigned, of two projects in one folder');
    assert.equal(projectOf(projects, 't3', 'C:\\Users\\dev\\Documents\\Codex'), '', 'kept without a project');
    assert.equal(projectOf(projects, 't4', 'c:\\projekte\\openauto ai\\'), process.platform === 'win32' ? 'Lautwerk - Codex' : null, 'not assigned: the one project of the folder');
    assert.equal(projectOf(projects, 't5', 'C:\\Projekte\\Custarium'), null, 'two projects in the folder: not known');
    assert.equal(projectOf(projects, 't9', 'C:\\elsewhere'), null, 'assigned to a project that is gone');
    assert.doesNotMatch(JSON.stringify([...projects.names.values()]), /secret/);
    assert.equal(parseCodexState('{"local-projects": '), null, 'half written');
    assert.equal(parseCodexState('{"local-projects": {"p": {"name": 5}}}'), null);
  });

  test('the app state is read again only after it changed, and a half-written file keeps the last projects', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-codex-p-')), '.codex-global-state.json');
    const write = (name: string) =>
      fs.writeFileSync(file, JSON.stringify({ 'local-projects': { p1: { name, rootPaths: [] } }, 'thread-project-assignments': { t1: { projectId: 'p1' } } }));
    let clock = 0;
    const projects = new CodexProjects(file, () => clock);
    assert.equal(await projects.projectOf('t1', undefined), null, 'no file yet');
    clock += CODEX_STATE_CHECK_MS;
    write('Lautwerk');
    assert.equal(await projects.projectOf('t1', undefined), 'Lautwerk');
    fs.writeFileSync(file, '{"local-projects": {"p1": ');
    assert.equal(await projects.projectOf('t1', undefined), 'Lautwerk', 'within the check interval nothing is read');
    clock += CODEX_STATE_CHECK_MS;
    assert.equal(await projects.projectOf('t1', undefined), 'Lautwerk', 'half written: the last good projects');
    clock += CODEX_STATE_CHECK_MS;
    write('Lautwerk - Codex');
    assert.equal(await projects.projectOf('t1', undefined), 'Lautwerk - Codex', 'renamed in the app');
  });

  test('are read only under the Codex folder, with the long-path prefix as the app sends it on Windows', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-codex-t-'));
    const codexRoot = path.join(home, 'sessions');
    fs.mkdirSync(path.join(codexRoot, '2026'), { recursive: true });
    const file = path.join(codexRoot, '2026', 'rollout.jsonl');
    fs.writeFileSync(file, `${JSON.stringify({ type: 'turn_context', payload: { approvals_reviewer: 'user' } })}\n${tokenCount(100_000, 258_400)}\n`);
    const reports: unknown[] = [];
    const reader = new ContextReader({ root: path.join(home, 'claude'), codexRoot, onUsage: (_, u) => reports.push(u) });
    const named = process.platform === 'win32' ? `\\\\?\\${file}` : file;
    assert.deepEqual(await reader.read('s', named, 'codex'), { used: 100_000, size: 258_400 });
    assert.equal(await reader.codexReviewer(file), 'user');
    assert.equal(await reader.read('s', file, 'claude'), null, 'not a Claude transcript folder');
    const outside = path.join(home, 'rollout.jsonl');
    fs.writeFileSync(outside, tokenCount(1, 2));
    assert.equal(await reader.read('s', outside, 'codex'), null);
    assert.equal(await reader.codexReviewer(outside), null);
    assert.equal(reports.length, 1);
    reader.stop();
  });

  describe('say who approves, however long the turn is', () => {
    const turn = (reviewer: string) => `${JSON.stringify({ type: 'turn_context', payload: { approvals_reviewer: reviewer } })}\n`;
    /** What a turn writes after its turn_context: lines of 1 MB, as a command's output or a picture makes them. */
    const output = (megabytes: number) => `${JSON.stringify({ type: 'response_item', payload: { output: 'x'.repeat(1024 * 1024) } })}\n`.repeat(megabytes);
    function transcript(content: string): { file: string; reader: ContextReader; shown: boolean[] } {
      const codexRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-codex-r-'));
      const file = path.join(codexRoot, 'rollout.jsonl');
      fs.writeFileSync(file, content);
      const shown: boolean[] = [];
      const reader = new ContextReader({ root: path.join(codexRoot, 'none'), codexRoot, onUsage: () => {}, onReviewer: (_, auto) => shown.push(auto) });
      return { file, reader, shown };
    }

    test('also when more than 8 MB follow, for a request and for the display', async () => {
      const { file, reader, shown } = transcript(turn('user') + turn('auto_review') + output(9));
      assert.equal(await reader.codexReviewer(file), 'auto_review');
      await reader.read('s', file, 'codex');
      assert.deepEqual(shown, [true]);
    });

    test('the latest turn counts, and only what was added is read again', async () => {
      const { file, reader } = transcript(turn('auto_review') + output(1));
      assert.equal(await reader.codexReviewer(file), 'auto_review');
      // The line that was found is gone; whoever still knows it has remembered it.
      const handle = fs.openSync(file, 'r+');
      fs.writeSync(handle, ' '.repeat(turn('auto_review').length - 1), 0);
      fs.closeSync(handle);
      assert.equal(await reader.codexReviewer(file), 'auto_review', 'nothing was added');
      fs.appendFileSync(file, output(1));
      assert.equal(await reader.codexReviewer(file), 'auto_review', 'the same turn goes on');
      fs.appendFileSync(file, turn('user') + output(1));
      assert.equal(await reader.codexReviewer(file), 'user', 'the next turn asks the user');
      fs.appendFileSync(file, output(1));
      assert.equal(await reader.codexReviewer(file), 'user');
    });

    test('a line that is still being written is read again once it is whole', async () => {
      const { file, reader } = transcript(turn('auto_review'));
      assert.equal(await reader.codexReviewer(file), 'auto_review');
      const next = `${JSON.stringify({ type: 'turn_context', payload: { approvals_reviewer: 'user', note: 'x'.repeat(600 * 1024) } })}\n`;
      fs.appendFileSync(file, next.slice(0, 20));
      assert.equal(await reader.codexReviewer(file), 'auto_review');
      // Longer than a piece of the search, and no line break in it yet.
      fs.appendFileSync(file, next.slice(20, 500 * 1024));
      assert.equal(await reader.codexReviewer(file), 'auto_review');
      fs.appendFileSync(file, next.slice(500 * 1024));
      assert.equal(await reader.codexReviewer(file), 'user');
    });

    test('a transcript that became shorter is another one and is read from its start', async () => {
      const { file, reader } = transcript(turn('auto_review') + output(1));
      assert.equal(await reader.codexReviewer(file), 'auto_review');
      fs.writeFileSync(file, turn('user') + tokenCount(1, 2));
      assert.equal(await reader.codexReviewer(file), 'user');
      fs.writeFileSync(file, '{"type":"session_meta"}\n');
      assert.equal(await reader.codexReviewer(file), null, 'what the old one said no longer counts');
    });
  });
});
