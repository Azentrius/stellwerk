// Questions over HTTP and the WebSocket: the hook only they have, a display that answers by number, and what
// goes back to Claude Code. The hook for every event gets each question as well, as in the app.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { WebSocket } from 'ws';
import { CODEX_HOOK_PATH, HOOK_PATH, QUESTION_HOOK_PATH } from '../src/config.ts';
import { displayKey, hookToken, MAX_OPEN_PERMISSIONS, MAX_OPEN_QUESTIONS, MAX_OPEN_QUESTIONS_PER_SESSION, startHub, type Hub, type HubOptions } from '../src/hub/hub.ts';
import type { ServerMessage, StateMessage } from '../src/shared/protocol.js';

const ROOT = path.join(import.meta.dirname, '..');
const TOKEN = 'a'.repeat(64);
const APP = 'local_11111111-2222-3333-4444-555555555555';
const hubs: Hub[] = [];
after(async () => {
  await Promise.all(hubs.map((hub) => hub.close()));
});

async function startTestHub(overrides: Partial<HubOptions> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-question-'));
  const auditFile = path.join(dir, 'audit.jsonl');
  const hub = await startHub({
    port: 0,
    token: TOKEN,
    holdMs: 300,
    questionHoldMs: 10_000,
    scale: 1,
    version: '0.0.0',
    sound: false,
    auditFile,
    uiRoot: path.join(ROOT, 'ui'),
    webRoot: path.join(dir, 'not-built'),
    log: () => {},
    ...overrides,
  });
  hubs.push(hub);
  return { hub, port: hub.port, auditFile };
}

interface Reply {
  status: number;
  body: string;
}

/** A hook event; the reply comes when the hub answers, `destroy` ends the connection as an agent would. */
function post(port: number, pathname: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  let req!: http.ClientRequest;
  const reply = new Promise<Reply>((resolve, reject) => {
    req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: pathname,
        headers: { Authorization: `Bearer ${hookToken(TOKEN)}`, 'Content-Type': 'application/json', 'X-Stellwerk-App-Session': APP, ...headers },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += String(chunk)));
        res.on('end', () => resolve({ status: res.statusCode!, body: text }));
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify({ session_id: 'session-1', cwd: 'C:\\Projekte\\shop-api', ...body }));
  });
  return { reply, destroy: () => req.destroy() };
}

const option = (label: string) => ({ label, description: `About ${label}` });
const COLOR = { question: 'Which colour?', header: 'Colour', multiSelect: false, options: [option('Red'), option('Blue')] };
const PARTS = { question: 'Which parts?', header: 'Parts', multiSelect: true, options: [option('Light'), option('Battery'), option('Frame')] };
const asks = (questions: unknown[] = [COLOR], extra: Record<string, unknown> = {}) => ({
  hook_event_name: 'PermissionRequest',
  tool_name: 'AskUserQuestion',
  tool_input: { questions },
  ...extra,
});
const ran = (questions: unknown[], answers: Record<string, unknown>) => ({ hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: { questions, answers } });
const EMPTY = { status: 200, body: '' };

/** What the app sends for one question: both hooks at once. The one for every event answers empty. */
async function ask(port: number, questions: unknown[] = [COLOR]) {
  const own = post(port, QUESTION_HOOK_PATH, asks(questions));
  assert.deepEqual(await post(port, HOOK_PATH, asks(questions)).reply, EMPTY);
  return own;
}

async function display(port: number) {
  const page = await new Promise<string>((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: 'POST', path: '/login', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'null' } },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += String(chunk)));
        res.on('end', () => resolve(text));
      },
    );
    req.on('error', reject);
    req.end(`key=${displayKey(TOKEN)}`);
  });
  const session = /name="stellwerk-session" content="([0-9a-f]{64})"/.exec(page)![1]!;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, ['stellwerk.v1', `stellwerk.session.${session}`], { origin: `http://127.0.0.1:${port}` });
  const messages: ServerMessage[] = [];
  const listeners = new Set<() => void>();
  ws.on('message', (data) => {
    messages.push(JSON.parse(String(data)) as ServerMessage);
    for (const listener of listeners) listener();
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const waitFor = (wanted: (message: ServerMessage) => boolean, timeoutMs = 3000): Promise<ServerMessage> =>
    new Promise((resolve, reject) => {
      const check = () => {
        const found = messages.findLast(wanted);
        if (!found) return;
        listeners.delete(check);
        clearTimeout(timer);
        resolve(found);
      };
      const timer = setTimeout(() => {
        listeners.delete(check);
        reject(new Error('the hub did not send the expected message'));
      }, timeoutMs);
      listeners.add(check);
      check();
    });
  const state = (wanted: (state: StateMessage) => boolean) => waitFor((m) => m.type === 'state' && wanted(m)) as Promise<StateMessage>;
  return {
    messages,
    state,
    send: (message: unknown) => ws.send(JSON.stringify(message)),
    /** The result of the next message about this request. */
    result: async (id: string, message: unknown) => {
      const before = messages.length;
      ws.send(JSON.stringify(message));
      return waitFor((m) => m.type === 'decision-result' && m.id === id && messages.indexOf(m) >= before);
    },
    open: async (question = 'Which colour?') => {
      const found = (s: StateMessage) => s.permissions.find((p) => p.outcome === null && p.questions?.[0]?.question === question);
      return found(await state((s) => found(s) !== undefined))!;
    },
    outcome: async (id: string, outcome: string) => {
      const found = (s: StateMessage) => s.permissions.find((p) => p.id === id && p.outcome === outcome);
      return found(await state((s) => found(s) !== undefined))!;
    },
    close: () => ws.close(),
  };
}

const auditLines = (file: string) =>
  fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>)
    : [];

/** The audit log once it has that many lines: the hub tells the display first and writes right after. */
async function auditedLines(file: string, count: number): Promise<Array<Record<string, unknown>>> {
  const until = Date.now() + 2000;
  while (auditLines(file).length < count && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20));
  return auditLines(file);
}

describe('a question answered on the display', () => {
  test('goes back as the questions with the labels picked, and counts once the tool ran with them', async () => {
    const { port, auditFile } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port, [COLOR, PARTS]);
    const card = await screen.open();
    assert.deepEqual([card.tool, card.input, card.questions, card.choices], ['AskUserQuestion', {}, [COLOR, PARTS], null]);
    assert.ok(card.holdUntil - card.receivedAt === 10_000, 'the hold time of questions, not of permissions');
    const session = (await screen.state((s) => s.sessions.length === 1)).sessions[0]!;
    assert.deepEqual([session.status, session.waitingFor], ['waiting', null]);

    assert.deepEqual(await screen.result(card.id, { type: 'answer', id: card.id, choices: [[1], [2, 0]] }), { type: 'decision-result', id: card.id, ok: true });
    const reply = await own.reply;
    assert.equal(reply.status, 200);
    const answers = { 'Which colour?': 'Blue', 'Which parts?': 'Light, Frame' };
    assert.deepEqual(JSON.parse(reply.body), {
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput: { questions: [COLOR, PARTS], answers } } },
    });
    assert.deepEqual((await screen.outcome(card.id, 'answer-sent')).choices, [[1], [2, 0]]);
    await post(port, HOOK_PATH, ran([COLOR, PARTS], answers)).reply;
    await screen.outcome(card.id, 'answered');
    const lines = await auditedLines(auditFile, 2);
    assert.deepEqual(lines.map((l) => [l.result, l.answers]), [['answer-sent', answers], ['answered', answers]]);
    assert.equal((await screen.state((s) => s.decisions?.[0]?.outcome === 'answered')).decisions.length, 1, 'one line in the last decisions');
    screen.close();
  });

  test('a question from T3 Code is answered the same way; answered there first, its card ends', async () => {
    const { port } = await startTestHub();
    const screen = await display(port);
    const inT3 = { 'X-Stellwerk-App-Session': '', 'X-Stellwerk-T3-Thread': '7c9e6679-7425-40de-944b-e07fc1f90ae7', 'X-Stellwerk-Entrypoint': 't3-code' };
    const own = post(port, QUESTION_HOOK_PATH, asks([COLOR]), inT3);
    assert.deepEqual(await post(port, HOOK_PATH, asks([COLOR]), inT3).reply, EMPTY);
    const card = await screen.open();
    assert.equal(card.inT3, true);
    assert.deepEqual(await screen.result(card.id, { type: 'decide', id: card.id, decision: 'allow' }), { type: 'decision-result', id: card.id, ok: false, reason: 'invalid' });
    screen.send({ type: 'answer', id: card.id, choices: [[1]] });
    const answers = { 'Which colour?': 'Blue' };
    assert.deepEqual(JSON.parse((await own.reply).body).hookSpecificOutput.decision, { behavior: 'allow', updatedInput: { questions: [COLOR], answers } });
    await post(port, HOOK_PATH, ran([COLOR], answers), inT3).reply;
    await screen.outcome(card.id, 'answered');

    const second = post(port, QUESTION_HOOK_PATH, asks([PARTS]), inT3);
    const { id } = await screen.open('Which parts?');
    await post(port, HOOK_PATH, ran([PARTS], { 'Which parts?': 'Frame' }), inT3).reply;
    await screen.outcome(id, 'decided-in-app');
    assert.deepEqual(await second.reply, EMPTY);
    screen.close();
  });

  test('a long question with odd spaces is answered under its own words, not the short form of the lists', async () => {
    const { port } = await startTestHub();
    const screen = await display(port);
    const long = { ...COLOR, question: `  Which   colour,\n${'given all that was said before, '.repeat(20)}then? ` };
    const own = await ask(port, [long]);
    const { id } = await screen.open(long.question);
    screen.send({ type: 'answer', id, choices: [[0]] });
    const { updatedInput } = (JSON.parse((await own.reply).body) as { hookSpecificOutput: { decision: { updatedInput: unknown } } }).hookSpecificOutput.decision;
    assert.deepEqual(updatedInput, { questions: [long], answers: { [long.question]: 'Red' } });
    screen.close();
  });

  test('the hub stops before the confirmation: the audit log does not leave it at sent', async () => {
    const { hub, port, auditFile } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port);
    const { id } = await screen.open();
    screen.send({ type: 'answer', id, choices: [[0]] });
    await own.reply;
    await hub.close();
    assert.deepEqual(auditLines(auditFile).map((l) => l.result), ['answer-sent', 'answer-unconfirmed']);
  });

  test('an answer nothing confirms ends as not confirmed', async () => {
    const { port, auditFile } = await startTestHub({ confirmMs: 80 });
    const screen = await display(port);
    const own = await ask(port);
    const { id } = await screen.open();
    screen.send({ type: 'answer', id, choices: [[0]] });
    await own.reply;
    await screen.outcome(id, 'answer-unconfirmed');
    assert.deepEqual((await auditedLines(auditFile, 2)).map((l) => l.result), ['answer-sent', 'answer-unconfirmed']);
    screen.close();
  });

  test('the app was faster: the answer did not count, and the display says so', async () => {
    const { port } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port);
    const { id } = await screen.open();
    screen.send({ type: 'answer', id, choices: [[1]] });
    await own.reply;
    await post(port, HOOK_PATH, ran([COLOR], { 'Which colour?': 'Red' })).reply;
    assert.equal((await screen.outcome(id, 'decided-in-app')).choices, null);
    screen.close();
  });

  test('nothing but the numbers of the options offered is taken, and never a decision', async () => {
    const { port, auditFile } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port, [COLOR, PARTS]);
    const { id } = await screen.open();
    for (const choices of [[[0]], [[0], []], [[0, 1], [0]], [[2], [0]], [[0], [1, 1]]]) {
      assert.deepEqual(await screen.result(id, { type: 'answer', id, choices }), { type: 'decision-result', id, ok: false, reason: 'invalid' }, JSON.stringify(choices));
    }
    for (const decision of ['allow', 'deny']) {
      assert.deepEqual(await screen.result(id, { type: 'decide', id, decision }), { type: 'decision-result', id, ok: false, reason: 'invalid' }, decision);
    }
    // Texts and forms the messages do not have get no answer at all, and change nothing.
    for (const choices of [['Red', 'Light'], [[0], [9]], [[-1], [0]], 'x']) screen.send({ type: 'answer', id, choices });
    assert.equal((await screen.open()).id, id, 'still open');
    assert.deepEqual(auditLines(auditFile), []);
    own.reply.catch(() => {});
    own.destroy();
    screen.close();
  });

  test('an answer to a permission is refused: a permission is decided, and its input never changes', async () => {
    const { port } = await startTestHub({ holdMs: 10_000 });
    const screen = await display(port);
    const bash = post(port, HOOK_PATH, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } });
    const { id } = (await screen.state((s) => s.permissions.length === 1)).permissions[0]!;
    assert.deepEqual(await screen.result(id, { type: 'answer', id, choices: [[0]] }), { type: 'decision-result', id, ok: false, reason: 'invalid' });
    screen.send({ type: 'decide', id, decision: 'allow' });
    assert.deepEqual(JSON.parse((await bash.reply).body), { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
    screen.close();
  });

  test('only once, also from two displays', async () => {
    const { port } = await startTestHub();
    const [one, two] = [await display(port), await display(port)];
    const own = await ask(port);
    const { id } = await one.open();
    await two.open();
    assert.equal(((await one.result(id, { type: 'answer', id, choices: [[0]] })) as { ok: boolean }).ok, true);
    assert.deepEqual(await two.result(id, { type: 'answer', id, choices: [[1]] }), { type: 'decision-result', id, ok: false, reason: 'already-decided' });
    assert.match((await own.reply).body, /"Which colour\?":"Red"/);
    one.close();
    two.close();
  });
});

describe('a question that ends another way', () => {
  test('answered in the app: the card goes, the held hook gets nothing', async () => {
    const { port, auditFile } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port);
    const { id } = await screen.open();
    await post(port, HOOK_PATH, ran([COLOR], { 'Which colour?': 'My own words' })).reply;
    await screen.outcome(id, 'decided-in-app');
    assert.deepEqual(await own.reply, EMPTY);
    assert.deepEqual((await auditedLines(auditFile, 1)).map((l) => [l.result, l.answers]), [['decided-in-app', undefined]]);
    screen.close();
  });

  for (const how of ['left to the app', 'its time is up'] as const) {
    test(`${how}: nothing goes back, and the session waits for an answer in the app`, async () => {
      const { port } = await startTestHub({ questionHoldMs: how === 'its time is up' ? 150 : 10_000 });
      const screen = await display(port);
      const own = await ask(port);
      if (how === 'left to the app') {
        const { id } = await screen.open();
        screen.send({ type: 'decide', id, decision: 'app' });
      }
      assert.deepEqual(await own.reply, EMPTY);
      const { sessions } = await screen.state((s) => s.sessions[0]?.waitingFor === 'question');
      assert.deepEqual([sessions[0]?.status, sessions[0]?.question], ['waiting', 'Which colour?']);
      screen.close();
    });
  }

  test('the session ends, or the hub stops: the held hook gets nothing', async () => {
    const { hub, port, auditFile } = await startTestHub();
    const screen = await display(port);
    let own = await ask(port);
    const { id } = await screen.open();
    await post(port, HOOK_PATH, { hook_event_name: 'SessionEnd', reason: 'other' }).reply;
    await screen.outcome(id, 'aborted');
    assert.deepEqual(await own.reply, EMPTY);
    own = await ask(port, [PARTS]);
    await screen.open('Which parts?');
    const [reply] = await Promise.all([own.reply, hub.close()]);
    assert.deepEqual(reply, EMPTY);
    assert.deepEqual(auditLines(auditFile).map((l) => l.result), ['aborted', 'handed-to-app']);
  });

  test('the agent hangs up without an answer: it may still ask in the app, and an answer here is too late', async () => {
    const { port } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port);
    own.reply.catch(() => {});
    const { id } = await screen.open();
    own.destroy();
    await screen.outcome(id, 'handed-to-app');
    await screen.state((s) => s.sessions[0]?.waitingFor === 'question');
    assert.deepEqual(await screen.result(id, { type: 'answer', id, choices: [[0]] }), { type: 'decision-result', id, ok: false, reason: 'already-decided' });
    // The agent goes on and asks the same again: that is a question of its own, with a card.
    await post(port, HOOK_PATH, { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {} }).reply;
    await screen.state((s) => s.sessions[0]?.status === 'working');
    const again = await ask(port);
    again.reply.catch(() => {});
    await screen.state((s) => s.permissions.some((p) => p.id !== id && p.outcome === null));
    again.destroy();
    screen.close();
  });
});

describe('what the hook for questions does not hold', () => {
  const refused: Array<[string, Record<string, unknown>, Record<string, string>?]> = [
    ['a permission', { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } }],
    ['a plan', { hook_event_name: 'PermissionRequest', tool_name: 'ExitPlanMode', tool_input: { plan: '# Plan' } }],
    ['another event', { hook_event_name: 'Stop' }],
    ['the tool after it ran', ran([COLOR], { 'Which colour?': 'Red' })],
    ['a question with an answer filled in', asks([COLOR], { tool_input: { questions: [COLOR], answers: { 'Which colour?': 'Red' } } })],
    ['a question with a preview', asks([{ ...COLOR, options: [{ ...option('Red'), preview: 'x' }, option('Blue')] }])],
    ["a subagent's question", asks([COLOR], { agent_id: 'sub-1' })],
    ["an MCP server's tool of that name", asks([COLOR], { mcp_server: { name: 'other' } })],
    ['a session outside the desktop app', asks(), { 'X-Stellwerk-App-Session': '' }],
    ['a thread of T3 Code of another form', asks(), { 'X-Stellwerk-App-Session': '', 'X-Stellwerk-T3-Thread': 'thread:delegated-task:1', 'X-Stellwerk-Entrypoint': 't3-code' }],
    ['Claude Code in a terminal inside T3 Code', asks(), { 'X-Stellwerk-App-Session': '', 'X-Stellwerk-T3-Thread': '7c9e6679-7425-40de-944b-e07fc1f90ae7', 'X-Stellwerk-Entrypoint': 'cli' }],
    ['a session id that is none', asks(), { 'X-Stellwerk-App-Session': '$CLAUDE_CODE_HOST_SESSION_ID' }],
  ];
  for (const [what, body, headers] of refused) {
    test(`${what} goes back empty at once, without a card`, async () => {
      const { port, auditFile } = await startTestHub();
      const screen = await display(port);
      const started = Date.now();
      assert.deepEqual(await post(port, QUESTION_HOOK_PATH, body, headers).reply, EMPTY);
      assert.ok(Date.now() - started < 1000);
      // The next event the display hears of shows that no card came before it.
      await post(port, HOOK_PATH, { hook_event_name: 'UserPromptSubmit', prompt: 'x' }).reply;
      assert.deepEqual((await screen.state((s) => s.sessions.length === 1)).permissions, []);
      assert.deepEqual(auditLines(auditFile), []);
      screen.close();
    });
  }

  test('a question over the other addresses gets no card', async () => {
    const { port } = await startTestHub();
    const screen = await display(port);
    assert.deepEqual(await post(port, HOOK_PATH, asks()).reply, EMPTY);
    await post(port, CODEX_HOOK_PATH, { ...asks(), turn_id: 't' }).reply;
    assert.deepEqual((await screen.state((s) => s.sessions.some((x) => x.waitingFor === 'question'))).permissions.filter((p) => p.questions), []);
    screen.close();
  });

  test('the address asks for the token like the others', async () => {
    const { port } = await startTestHub();
    assert.equal((await post(port, QUESTION_HOOK_PATH, asks(), { Authorization: `Bearer ${'b'.repeat(64)}` }).reply).status, 401);
    assert.equal((await post(port, QUESTION_HOOK_PATH, asks(), { Host: 'evil.example' }).reply).status, 403);
    assert.equal((await post(port, QUESTION_HOOK_PATH, asks(), { 'Content-Type': 'text/plain' }).reply).status, 415);
  });

  test('the same question twice at once: only the first gets a card', async () => {
    const { port } = await startTestHub();
    const screen = await display(port);
    const own = await ask(port);
    own.reply.catch(() => {});
    await screen.open();
    assert.deepEqual(await post(port, QUESTION_HOOK_PATH, asks()).reply, EMPTY);
    own.destroy();
    screen.close();
  });

  test('too many questions stay with the app, of one session and of all; permissions are held all the same', async () => {
    const { port } = await startTestHub({ holdMs: 10_000 });
    const screen = await display(port);
    const held: Array<ReturnType<typeof post>> = [];
    const question = (session: number, n: number) => post(port, QUESTION_HOOK_PATH, asks([{ ...COLOR, question: `Question ${n}?` }], { session_id: `session-${session}` }));
    for (let i = 0; i < MAX_OPEN_QUESTIONS; i++) held.push(question(Math.floor(i / MAX_OPEN_QUESTIONS_PER_SESSION), i));
    for (const { reply } of held) reply.catch(() => {});
    const open = (s: StateMessage) => s.permissions.filter((p) => p.outcome === null).length;
    await screen.state((s) => open(s) === MAX_OPEN_QUESTIONS);
    assert.deepEqual(await question(0, 100).reply, EMPTY, 'one more of a session with its share');
    assert.deepEqual(await question(99, 101).reply, EMPTY, 'one more of another session');
    for (let i = 0; i < MAX_OPEN_PERMISSIONS; i++) held.push(post(port, HOOK_PATH, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: `cmd ${i}` } }));
    for (const { reply } of held) reply.catch(() => {});
    await screen.state((s) => open(s) === MAX_OPEN_QUESTIONS + MAX_OPEN_PERMISSIONS);
    for (const { destroy } of held) destroy();
    screen.close();
  });
});
