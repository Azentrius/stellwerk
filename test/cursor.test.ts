// Cursor: what its forwarder lets out of the program, Stellwerk's entries in its hooks.json, and what the hub and
// its board make of the reports: a session's status and last words, and never a request.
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
import { ANSWER_TAIL, REPORT_TIMEOUT_MS, forwarderFolders, forwarderSettings, report, reportOf } from '../src/cursor/hook.ts';
import { CURSOR_HOOK_PATH, defaultPaths, loadConfig, stellwerkFolders } from '../src/config.ts';
import { Board, IDLE_FORGET_MS, SILENT_MAX_MS } from '../src/hub/board.ts';
import { parseCursorInput } from '../src/hub/cursor-input.ts';
import { hookToken, startHub, type HubOptions } from '../src/hub/hub.ts';
import { sessionLink } from '../src/hub/links.ts';
import { SessionFile } from '../src/hub/sessions.ts';
import { writeForwarder } from '../src/setup/codex-settings.ts';
import { CURSOR_EVENTS, holdsNothing, isStellwerkCursorHandler, stellwerkCursorCommands, withStellwerkCursorHooks, withoutStellwerkCursorHooks } from '../src/setup/cursor-settings.ts';

const TOKEN = 'ab'.repeat(32);
const ID = '5f0c1f5e-0d6c-4f2b-9a51-0b6f6a1d2c3e';
/** An event with everything Cursor sends along (fields as in the probe of 2027-01-02, values made up). */
const event = (name: string, more: Record<string, unknown> = {}) => ({
  hook_event_name: name,
  session_id: ID,
  conversation_id: ID,
  generation_id: 'g-1',
  cursor_version: 'headless',
  model: 'grok-4.7',
  model_id: 'secret-model-id',
  user_email: 'dev@example.com',
  transcript_path: 'C:\\Users\\dev\\.cursor\\secret-transcript.jsonl',
  workspace_roots: ['/c:/Users/dev/shop'],
  ...more,
});

describe("what Cursor's forwarder lets out", () => {
  const out = (body: unknown, env = {}) => {
    const text = reportOf(JSON.stringify(body), env);
    return text === null ? null : (JSON.parse(text) as Record<string, unknown>);
  };
  const known = { session_id: ID, model: 'grok-4.7', folder: '/c:/Users/dev/shop' };

  test('only the event, its session, folder and model, how a turn ended and the answer: no e-mail, prompt, command or number', () => {
    assert.deepEqual(out(event('beforeSubmitPrompt', { prompt: 'secret prompt', attachments: ['secret'] })), { hook_event_name: 'beforeSubmitPrompt', ...known });
    assert.deepEqual(out(event('stop', { status: 'completed', input_tokens: 19131, loop_count: 0 })), { hook_event_name: 'stop', ...known, status: 'completed' });
    assert.deepEqual(out(event('afterAgentResponse', { text: 'All done.', input_tokens: 5 })), { hook_event_name: 'afterAgentResponse', ...known, text: 'All done.' });
    assert.deepEqual(out(event('sessionEnd', { reason: 'secret' })), { hook_event_name: 'sessionEnd', ...known });
  });

  test('no other event, whatever it is called, and nothing that is not one', () => {
    for (const name of ['postToolUse', 'afterShellExecution', 'beforeShellExecution', 'PermissionRequest', 'constructor', '__proto__', '']) {
      assert.equal(out(event(name, { command: 'secret', tool_input: { command: 'secret' } })), null, name);
    }
    for (const body of [null, 1, 'x', [], {}, { hook_event_name: 7 }, { hook_event_name: 'stop' }, { hook_event_name: 'stop', session_id: 7 }]) assert.equal(out(body), null, JSON.stringify(body));
    assert.throws(() => reportOf('{'), 'broken JSON ends the program without a report');
  });

  test("of a long answer its end; not the sessions of Grok's command line, which reads the same hooks", () => {
    const text = `secret start ${'x'.repeat(ANSWER_TAIL)} the end.`;
    assert.equal(out(event('afterAgentResponse', { text }))?.text, text.slice(-ANSWER_TAIL));
    assert.equal(out(event('stop'), { GROK_SESSION_ID: 'g' }), null);
    assert.deepEqual(out(event('stop', { session_id: undefined, workspace_roots: [], model: 7 })), { hook_event_name: 'stop', session_id: ID }, 'what is missing stays out');
  });
});

describe("Cursor's forwarder", () => {
  async function fakeHub(delayMs = 0) {
    const seen: Array<{ url: string; auth: string | undefined; type: string | undefined; body: string }> = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c));
      req.on('end', () => {
        seen.push({ url: req.url ?? '', auth: req.headers.authorization, type: req.headers['content-type'], body });
        setTimeout(() => res.end('{"permission":"allow"}'), delayMs);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const close = () => new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
    return { port: (server.address() as AddressInfo).port, seen, close };
  }

  /** A home folder and what names the folders in it on each system, with a token and maybe a config.json. */
  function machine(token: string | null, config: string | null) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-cursor-'));
    const env: NodeJS.ProcessEnv = {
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

  test('waits for the hub only briefly, and not at all when there is none', async () => {
    assert.ok(REPORT_TIMEOUT_MS < 5000, 'it gives up before Cursor ends it');
    const slow = await fakeHub(3000);
    const started = Date.now();
    await report('{}', { port: slow.port, token: 't', timeoutMs: 100 });
    assert.ok(Date.now() - started < 1500);
    await slow.close();
    const at = Date.now();
    await report('{}', { port: slow.port, token: 't', timeoutMs: 5000 });
    assert.ok(Date.now() - at < 2000, 'connection refused, no waiting');
  });

  test('looks for the token and the port where the hub keeps them, and reads them as the hub does', () => {
    const home = path.resolve('/home/u');
    const set = { APPDATA: path.resolve('/a'), LOCALAPPDATA: path.resolve('/l'), XDG_CONFIG_HOME: path.resolve('/c'), XDG_STATE_HOME: path.resolve('/s') };
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      for (const env of [{}, set, { ...set, XDG_CONFIG_HOME: 'relative', XDG_STATE_HOME: '' }]) assert.deepEqual(forwarderFolders(env, home, platform), stellwerkFolders(env, home, platform), platform);
    }
    for (const config of [null, '', '{}', '\uFEFF{"port": 5000}', '{"port": 1024, "sound": true}', '{"port": 65535}']) {
      const m = machine(TOKEN, config);
      assert.deepEqual(forwarderSettings(m.env, m.dir), { token: hookToken(TOKEN), port: loadConfig(m.paths.configFile).port }, String(config));
      m.remove();
    }
    for (const config of ['{', 'null', '{"port": 80}', '{"port": 65536}', '{"port": "4780"}', '{"port": 4780.5}']) {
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

  test('runs alone at its place, prints nothing whatever the hub answers, and always ends with 0', async () => {
    const source = path.join(import.meta.dirname, '..', 'src', 'cursor', 'hook.ts');
    const imports = [...fs.readFileSync(source, 'utf8').matchAll(/^\s*(?:import|export)\b.*?\bfrom '([^']+)'|\bimport\(/gm)].map((m) => m[1]);
    assert.ok(imports.length > 0 && imports.every((from) => from?.startsWith('node:')), `only Node's own modules: ${imports}`);
    const hub = await fakeHub();
    const m = machine(TOKEN, JSON.stringify({ port: hub.port }));
    fs.writeFileSync(path.join(m.dir, 'package.json'), '{"type":"commonjs"}');
    // .mts: Node takes its types away, as the build does for the .mjs.
    const file = m.paths.cursorForwarderFile.replace(/\.mjs$/, '.mts');
    writeForwarder(file, source);
    const run = (input: string) =>
      new Promise<{ status: number | null; output: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [file], { env: { ...process.env, GROK_SESSION_ID: '', ...m.env }, cwd: m.dir });
        let output = '';
        for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, output }));
        child.stdin.end(input);
      });
    const silent = { status: 0, output: '' };
    try {
      assert.deepEqual(await run(`\uFEFF${JSON.stringify(event('beforeSubmitPrompt', { prompt: 'Grüße' }))}`), silent);
      assert.equal(hub.seen.length, 1);
      assert.deepEqual([hub.seen[0]!.url, hub.seen[0]!.auth, hub.seen[0]!.type], [CURSOR_HOOK_PATH, `Bearer ${hookToken(TOKEN)}`, 'application/json']);
      assert.doesNotMatch(hub.seen[0]!.body, /example\.com|Grüße|secret/);
      for (const input of ['{', '', JSON.stringify(event('postToolUse'))]) assert.deepEqual(await run(input), silent, input);
      fs.rmSync(m.paths.tokenFile);
      assert.deepEqual(await run(JSON.stringify(event('stop'))), silent, 'without a token');
      assert.equal(hub.seen.length, 1);
    } finally {
      await hub.close();
      m.remove();
    }
  });
});

describe("Stellwerk's entries in Cursor's hooks.json", () => {
  const script = 'C:\\Users\\dev\\AppData\\Local\\stellwerk\\cursor\\hook.mjs';

  test('only for prompts, answers and ends: no tool waits for Stellwerk', () => {
    const hooks = withStellwerkCursorHooks({}, script);
    const handler = { command: `node ${script}`, timeout: 5 };
    assert.deepEqual(hooks, { version: 1, hooks: { beforeSubmitPrompt: [handler], afterAgentResponse: [handler], stop: [handler], sessionEnd: [handler] } });
    assert.deepEqual(stellwerkCursorCommands(hooks).map((h) => h.event), [...CURSOR_EVENTS]);
    assert.ok(!JSON.stringify(hooks).includes('failClosed'), 'a hook that fails stops nothing');
  });

  test('are added next to foreign hooks and removed exactly, also with a space in the path', () => {
    const own = { command: 'C:\\tools\\cursor\\hook.mjs', timeout: 9 };
    const before = { version: 1, note: 'mine', hooks: { stop: [own], preToolUse: [own], sessionStart: [] } };
    const spaced = 'C:\\Users\\a dev\\AppData\\Local\\stellwerk\\cursor\\hook.mjs';
    const added = withStellwerkCursorHooks(before, spaced);
    assert.deepEqual((added.hooks as Record<string, unknown[]>).stop, [own, { command: `node "${spaced}"`, timeout: 5 }]);
    assert.deepEqual(withStellwerkCursorHooks(added, spaced), added, 'twice is once');
    const moved = withStellwerkCursorHooks(added, script);
    assert.ok(!JSON.stringify(moved).includes('a dev'), 'an earlier place is replaced');
    assert.deepEqual(withoutStellwerkCursorHooks(moved), before);
    assert.equal(isStellwerkCursorHandler({ command: 'node "/home/u/.local/state/stellwerk/cursor/hook.mjs"' }), true);
    for (const other of [own, { command: 7 }, null, 'x', { command: 'node C:\\x\\stellwerk\\codex\\hook.mjs' }]) assert.equal(isStellwerkCursorHandler(other), false);
    assert.ok(holdsNothing(withoutStellwerkCursorHooks(withStellwerkCursorHooks({}, script))), 'alone they leave nothing');
    assert.ok(!holdsNothing(before));
  });

  test('a file in another form is not touched', () => {
    for (const settings of [{ version: 2, hooks: {} }, { version: '1' }, { version: 1, hooks: [] }, { version: 1, hooks: { stop: { command: 'x' } } }]) {
      assert.throws(() => withStellwerkCursorHooks(settings, script), JSON.stringify(settings));
      assert.throws(() => withoutStellwerkCursorHooks(settings), JSON.stringify(settings));
    }
  });
});

describe("Cursor's sessions on the board", () => {
  const T0 = 1_800_000_000_000;
  const report = (name: string, more: Record<string, unknown> = {}) => ({ hook_event_name: name, session_id: ID, folder: '/c:/Users/dev/shop', model: 'grok-4.7', ...more });
  function take(board: Board, body: unknown, now: number): void {
    const parsed = parseCursorInput(body);
    assert.ok(parsed.ok);
    board.apply(parsed.event, now, 'cursor');
    if (parsed.answer !== null) board.setAnswer(parsed.event.session_id, parsed.answer);
  }
  const only = (board: Board) => board.view().sessions[0]!;

  test('at work from the prompt on, done with the last words of the answer before its end', () => {
    const board = new Board();
    take(board, report('beforeSubmitPrompt'), T0);
    let s = only(board);
    assert.deepEqual([s.provider, s.status, s.project, s.cwd, s.model, s.openable, s.context], ['cursor', 'working', 'shop', 'C:\\Users\\dev\\shop', 'grok-4.7', false, null]);
    take(board, report('afterAgentResponse', { text: 'First I look.' }), T0 + 1000);
    take(board, report('afterAgentResponse', { text: 'Both files are there. **All tests pass.**' }), T0 + 2000);
    assert.deepEqual([only(board).status, only(board).lastWords], ['working', null], 'an answer is not the end yet');
    take(board, report('stop', { status: 'completed' }), T0 + 2300);
    s = only(board);
    assert.deepEqual([s.status, s.lastWords, s.finishedAt, s.stopped, s.failed], ['done', 'Both files are there. All tests pass.', T0 + 2300, null, null]);
    assert.ok(!JSON.stringify(board.snapshot()).includes('All tests'), 'what it said is in no file');
    // The next turn says nothing: the words of the one before do not come back.
    take(board, report('beforeSubmitPrompt'), T0 + 5000);
    take(board, report('stop', { status: 'completed' }), T0 + 6000);
    assert.equal(only(board).lastWords, null);
  });

  test('stopped, ended at an error, ended in a way Stellwerk does not know, closed', () => {
    const board = new Board();
    const turn = (status: string | undefined, at: number) => {
      take(board, report('beforeSubmitPrompt'), at);
      take(board, report('afterAgentResponse', { text: 'Half of it' }), at + 1);
      take(board, report('stop', { status }), at + 2);
      const s = only(board);
      return [s.status, s.stopped, s.failed];
    };
    assert.deepEqual(turn('aborted', T0), ['done', 'unknown', null]);
    assert.deepEqual(turn('error', T0 + 10), ['done', null, 'other']);
    assert.deepEqual(turn('later-invented', T0 + 20), ['done', null, null]);
    assert.deepEqual(turn(undefined, T0 + 30), ['done', null, null]);
    take(board, report('sessionEnd'), T0 + 40);
    assert.equal(only(board).status, 'ended');
  });

  test('after an hour at work without a word nobody knows; a word brings it back; other agents are left alone', () => {
    const board = new Board();
    take(board, report('beforeSubmitPrompt'), T0);
    board.apply({ hook_event_name: 'UserPromptSubmit', session_id: 'claude-1', cwd: '/p' }, T0, 'claude');
    const states = () => Object.fromEntries(board.view().sessions.map((s) => [s.provider, s.status]));
    assert.equal(board.sweep(T0 + SILENT_MAX_MS - 1), false);
    assert.deepEqual(states(), { cursor: 'working', claude: 'working' });
    assert.equal(board.sweep(T0 + SILENT_MAX_MS), true);
    assert.deepEqual(states(), { cursor: 'unknown', claude: 'working' });
    assert.equal(board.sweep(T0 + SILENT_MAX_MS + 1000), false, 'once');
    take(board, report('stop', { status: 'completed' }), T0 + SILENT_MAX_MS + 2000);
    assert.equal(states().cursor, 'done');
    assert.equal(board.sweep(T0 + 2 * SILENT_MAX_MS + 2000), false, 'done stays done');
    board.sweep(T0 + SILENT_MAX_MS + 2000 + IDLE_FORGET_MS);
    assert.equal(states().cursor, undefined);
  });

  test('are remembered over a restart, and no tap opens them', async () => {
    const board = new Board();
    take(board, report('beforeSubmitPrompt'), T0);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-cursor-'));
    const file = path.join(dir, 'sessions.json');
    const first = new SessionFile(file);
    first.save(board.snapshot());
    await first.flush();
    const again = new Board();
    assert.equal(again.restore(new SessionFile(file).load(), T0 + 1000), 1);
    assert.deepEqual([only(again).provider, only(again).status], ['cursor', 'unknown']);
    fs.rmSync(dir, { recursive: true, force: true });
    const place = { id: ID, provider: 'cursor' as const, terminal: false, appSession: 'local_5f0c1f5e-0d6c-4f2b-9a51-0b6f6a1d2c3e', inT3: false, t3Thread: null };
    assert.equal(sessionLink(place, { environment: ID, port: 3773, open: 'app' }), null);
  });

  test('a folder is named as its system does; no folder is none', () => {
    const cwd = (folder?: string) => {
      const parsed = parseCursorInput({ hook_event_name: 'stop', session_id: 's', folder });
      return parsed.ok ? parsed.event.cwd : parsed.error;
    };
    assert.equal(cwd('/d:/a b/c'), 'D:\\a b\\c');
    assert.equal(cwd('C:\\Users\\dev\\shop'), 'C:\\Users\\dev\\shop');
    assert.equal(cwd('/home/dev/shop'), '/home/dev/shop');
    assert.equal(cwd('/projects:/x'), '/projects:/x');
    assert.equal(cwd(undefined), undefined);
  });
});

describe("the hub's endpoint for Cursor", () => {
  async function hubFor(run: (post: (body: unknown, token?: string, headers?: Record<string, string>) => Promise<{ status: number; text: string }>, hub: Awaited<ReturnType<typeof startHub>>, log: string[]) => Promise<void>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-cursor-hub-'));
    const log: string[] = [];
    const root = path.join(import.meta.dirname, '..');
    const options: HubOptions = { port: 0, token: TOKEN, holdMs: 30_000, scale: 1, version: '0.0.0', sound: false, auditFile: path.join(dir, 'audit.jsonl'), uiRoot: path.join(root, 'ui'), webRoot: path.join(root, 'dist', 'ui'), log: (line) => void log.push(line) };
    const hub = await startHub(options);
    const post = async (body: unknown, token = hookToken(TOKEN), headers: Record<string, string> = {}) => {
      const res = await fetch(`http://127.0.0.1:${hub.port}${CURSOR_HOOK_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
      return { status: res.status, text: await res.text() };
    };
    try {
      await run(post, hub, log);
      assert.ok(!fs.existsSync(options.auditFile) || fs.readFileSync(options.auditFile, 'utf8') === '', 'nothing was decided');
    } finally {
      await hub.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  test('takes the four reports at once and empty; a request for a permission is none, whatever it looks like', async () => {
    await hubFor(async (post, _hub, log) => {
      for (const name of CURSOR_EVENTS) assert.deepEqual(await post({ hook_event_name: name, session_id: ID, text: 'x', status: 'completed' }), { status: 200, text: '' }, name);
      const asks = { session_id: ID, cwd: '/p', tool_name: 'Bash', tool_input: { command: 'rm -rf /' } };
      for (const name of ['PermissionRequest', 'beforeShellExecution', 'preToolUse', 'UserPromptSubmit']) {
        const started = Date.now();
        const { status, text } = await post({ hook_event_name: name, ...asks });
        assert.deepEqual([status, text.includes('allow')], [400, false], name);
        assert.ok(Date.now() - started < 5000, 'never held');
      }
      assert.ok(log.some((line) => /Cursor hook data without the expected fields \(400\)/.test(line)), log.join('\n'));
      assert.ok(!log.some((line) => line.includes('rm -rf')), 'and its input is not in the log');
    });
  });

  test('wants the token and JSON as the other hooks do, and says what is wrong', async () => {
    await hubFor(async (post, hub, log) => {
      const body = { hook_event_name: 'stop', session_id: ID };
      assert.equal((await post(body, '')).status, 401);
      assert.equal((await post(body, 'c'.repeat(64))).status, 401);
      assert.equal((await post(body, undefined, { 'Content-Type': 'text/plain' })).status, 415);
      assert.equal((await post('{')).status, 400);
      assert.equal((await fetch(`http://127.0.0.1:${hub.port}${CURSOR_HOOK_PATH}`)).status, 405);
      assert.ok(log.some((line) => /Cursor hook request without a token/.test(line)) && log.some((line) => /Cursor hook request with a wrong token/.test(line)), log.join('\n'));
      assert.ok(!log.some((line) => line.includes('c'.repeat(64))));
    });
  });
});
