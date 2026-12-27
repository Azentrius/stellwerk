// The questions an agent asks: which form gets a card, what goes back, and how the board follows an answer.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Board, SETTLED_VISIBLE_MS } from '../src/hub/board.ts';
import { decisionWhat } from '../src/hub/decisions.ts';
import type { HookEvent, PermissionRequestEvent } from '../src/hub/hook-input.ts';
import { answersOf, questionsOf, sameAnswers } from '../src/hub/questions.ts';
import { pickTexts } from '../ui/src/i18n.ts';
import { answerNote } from '../ui/src/states.ts';

const option = (label: string, description = `About ${label}`) => ({ label, description });
const color = { question: 'Which colour?', header: 'Colour', multiSelect: false, options: [option('Red'), option('Blue')] };
const parts = { question: 'Which parts?', header: 'Parts', multiSelect: true, options: [option('Light'), option('Battery'), option('Frame')] };

describe('the form the display answers', () => {
  test('one to four questions with two to four answers each; what is left out has a default', () => {
    assert.deepEqual(questionsOf({ questions: [color, parts] }), [color, parts]);
    assert.deepEqual(questionsOf({ questions: [{ question: 'Go on?', options: [{ label: 'Yes' }, { label: 'No' }] }] }), [
      { question: 'Go on?', header: '', multiSelect: false, options: [{ label: 'Yes', description: '' }, { label: 'No', description: '' }] },
    ]);
  });

  const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...color, question: `Question ${i}?` }));
  const refused: Record<string, Record<string, unknown>> = {
    'no questions': {},
    'an empty list': { questions: [] },
    'five questions': { questions: many(5) },
    'one answer only': { questions: [{ ...color, options: [option('Red')] }] },
    'five answers': { questions: [{ ...color, options: ['a', 'b', 'c', 'd', 'e'].map((l) => option(l)) }] },
    'answers filled in beforehand': { questions: [color], answers: { 'Which colour?': 'Red' } },
    'notes filled in beforehand': { questions: [color], annotations: { 'Which colour?': { notes: 'yes' } } },
    'a field nobody knows': { questions: [color], metadata: { source: 'x' } },
    'an unknown field of a question': { questions: [{ ...color, preselect: 'Red' }] },
    'a preview': { questions: [{ ...color, options: [{ ...option('Red'), preview: '<b>' }, option('Blue')] }] },
    'the same question twice': { questions: [color, { ...parts, question: ' which  COLOUR? ' }] },
    'the same answer twice': { questions: [{ ...color, options: [option('Red'), option('red ')] }] },
    'the same answer in other code points': { questions: [{ ...color, options: [option('L\u00f6schen'), option('Lo\u0308schen')] }] },
    'an empty question': { questions: [{ ...color, question: '  ' }] },
    'an empty answer': { questions: [{ ...color, options: [option(' '), option('Blue')] }] },
    'a comma where several answers are joined with commas': { questions: [{ ...parts, options: [option('Light, front'), option('Battery')] }] },
    'a question too long': { questions: [{ ...color, question: 'x'.repeat(2001) }] },
    'an answer too long': { questions: [{ ...color, options: [option('x'.repeat(201)), option('Blue')] }] },
    'too much text together': { questions: many(4).map((q) => ({ ...q, question: `${q.question}${'x'.repeat(1900)}`, options: [option('Red', 'y'.repeat(200)), option('Blue')] })) },
    'no list': { questions: 'Which colour?' },
  };
  for (const [what, input] of Object.entries(refused)) test(`stays with the app: ${what}`, () => assert.equal(questionsOf(input), null));

  test('a comma is fine where one answer is picked', () => {
    assert.ok(questionsOf({ questions: [{ ...color, options: [option('Red, dark'), option('Blue')] }] }));
  });
});

describe('the answers that go back', () => {
  test('the labels of the options picked, by question, in the order of the options', () => {
    assert.deepEqual(answersOf([color, parts], [[1], [2, 0]]), { 'Which colour?': 'Blue', 'Which parts?': 'Light, Frame' });
  });

  for (const [what, choices] of Object.entries({
    'a question without an answer': [[0], []],
    'too few lists': [[0]],
    'too many lists': [[0], [0], [0]],
    'two answers where one is allowed': [[0, 1], [0]],
    'the same one twice': [[0], [1, 1]],
    'a number without an option': [[2], [0]],
    'a negative number': [[-1], [0]],
    'half a number': [[0.5], [0]],
  })) {
    test(`none for ${what}`, () => assert.equal(answersOf([color, parts], choices), null));
  }

  test('a question named like a property of every object keeps its answer', () => {
    const odd = { ...color, question: '__proto__' };
    const answers = answersOf([odd], [[0]])!;
    assert.equal(JSON.stringify({ answers }), '{"answers":{"__proto__":"Red"}}');
    assert.equal(sameAnswers(JSON.parse('{"answers":{"__proto__":"Red"}}') as Record<string, unknown>, answers), true);
  });

  test('told apart from other answers, as a text or as a list; not known without any', () => {
    const sent = { 'Which parts?': 'Light, Frame' };
    assert.equal(sameAnswers({ answers: { 'Which parts?': 'Light, Frame' } }, sent), true);
    assert.equal(sameAnswers({ answers: { 'Which parts?': ['Light', 'Frame'] } }, sent), true);
    assert.equal(sameAnswers({ answers: { 'Which parts?': 'Light' } }, sent), false);
    assert.equal(sameAnswers({ answers: { ...sent, more: 'x' } }, sent), false);
    assert.equal(sameAnswers({}, sent), null);
    assert.equal(sameAnswers(undefined, sent), null);
  });
});

describe('a question on the board', () => {
  const S = 'session-1';
  const event = (name: string, extra: Record<string, unknown> = {}) => ({ hook_event_name: name, session_id: S, cwd: 'C:\\shop', ...extra }) as HookEvent;
  const asks = (questions: unknown[]) =>
    ({ hook_event_name: 'PermissionRequest', session_id: S, cwd: 'C:\\shop', tool_name: 'AskUserQuestion', tool_input: { questions } }) as PermissionRequestEvent;
  const ran = (questions: unknown[], answers?: Record<string, unknown>) => event('PostToolUse', { tool_name: 'AskUserQuestion', tool_input: { questions, ...(answers ? { answers } : {}) } });
  const hold = (board: Board, id: string, question = color, now = 1000) => board.addPermission(id, asks([question]), now, 600_000, 'claude', [question]);
  const send = (board: Board, id: string, n: number, now: number, question = color) => board.answer(id, [[n]], answersOf([question], [[n]])!, now);
  const card = (board: Board, id: string) => board.view().permissions.find((p) => p.id === id);
  const outcomes = (settled: Array<{ permission: { id: string }; outcome: string }>) => settled.map((s) => [s.permission.id, s.outcome]);

  test('waits for the person, with nothing waiting in the app while the card stands; the input stays in the hub', () => {
    const board = new Board();
    hold(board, 'q');
    // The hook for all events gets the question too, before or after.
    board.askUser(asks([color]), 1001);
    const [session] = board.view().sessions;
    assert.deepEqual([session?.status, session?.waitingFor, session?.question], ['waiting', null, null]);
    assert.deepEqual(card(board, 'q')?.questions, [color]);
    assert.deepEqual(card(board, 'q')?.input, {});
    // The reminder of the app a few seconds later changes nothing.
    board.apply(event('Notification', { notification_type: 'permission_prompt' }), 7000);
    assert.equal(board.view().sessions[0]?.waitingFor, null);
  });

  test('a permission next to it goes first in the status', () => {
    const board = new Board();
    hold(board, 'q');
    board.addPermission('p', { ...asks([]), tool_name: 'Bash', tool_input: { command: 'ls' } }, 1001, 60_000);
    assert.equal(board.view().sessions[0]?.status, 'permission');
  });

  for (const outcome of ['timed-out', 'handed-to-app'] as const) {
    test(`${outcome}: goes on waiting in the app, as a question and not as a permission`, () => {
      const board = new Board();
      hold(board, 'q');
      assert.ok(board.settle('q', outcome, 2000));
      const [session] = board.view().sessions;
      assert.deepEqual([session?.status, session?.waitingFor, session?.question], ['waiting', 'question', 'Which colour?']);
    });
  }

  test('sent is not yet answered; the tool that ran with these answers makes it so', () => {
    const board = new Board();
    hold(board, 'q');
    assert.ok(send(board, 'q', 1, 2000));
    assert.deepEqual([card(board, 'q')?.outcome, card(board, 'q')?.choices, board.view().sessions[0]?.status], ['answer-sent', [[1]], 'working']);
    assert.deepEqual(outcomes(board.apply(ran([color], { 'Which colour?': 'Blue' }), 2030)), [['q', 'answered']]);
    assert.deepEqual([card(board, 'q')?.outcome, card(board, 'q')?.choices], ['answered', [[1]]]);
    assert.equal(send(board, 'q', 0, 2040), false, 'only once');
  });

  test('ran with other answers: the app was faster, and the card does not claim its own', () => {
    const board = new Board();
    hold(board, 'q');
    send(board, 'q', 1, 2000);
    assert.deepEqual(outcomes(board.apply(ran([color], { 'Which colour?': 'Red' }), 2030)), [['q', 'decided-in-app']]);
    assert.equal(card(board, 'q')?.choices, null);
  });

  test('never confirmed: not sure, until a late word after all', () => {
    const board = new Board();
    hold(board, 'q');
    assert.equal(board.unconfirmed('q', 2000), false, 'nothing was sent');
    send(board, 'q', 1, 2000);
    assert.ok(board.unconfirmed('q', 7000));
    assert.equal(card(board, 'q')?.outcome, 'answer-unconfirmed');
    // It may still stand in the app, so the session does not claim to work.
    assert.deepEqual([board.view().sessions[0]?.status, board.view().sessions[0]?.waitingFor], ['waiting', 'question']);
    board.sweep(7000 + SETTLED_VISIBLE_MS - 1);
    assert.deepEqual(outcomes(board.apply(ran([color], { 'Which colour?': 'Blue' }), 9000)), [['q', 'answered']]);
    assert.equal(board.view().sessions[0]?.status, 'working');
  });

  test('never confirmed, but the turn is over: nothing waits any more', () => {
    const board = new Board();
    hold(board, 'q');
    send(board, 'q', 1, 2000);
    board.apply(event('Stop'), 3000);
    assert.ok(board.unconfirmed('q', 7000));
    assert.equal(board.view().sessions[0]?.status, 'done');
  });

  test('answered in the app: PostToolUse ends the card with the same questions, not the other one', () => {
    const board = new Board();
    hold(board, 'one');
    hold(board, 'two', parts, 1001);
    assert.deepEqual(outcomes(board.apply(ran([parts], { 'Which parts?': 'Light' }), 2000)), [['two', 'decided-in-app']]);
    assert.equal(card(board, 'one')?.outcome, null);
    // A question the display never had ends none.
    assert.deepEqual(board.apply(ran([{ ...color, question: 'Another?' }], { 'Another?': 'Red' }), 2001), []);
    // Without what was asked, only the single one left can be meant.
    assert.deepEqual(outcomes(board.apply(event('PostToolUse', { tool_name: 'AskUserQuestion', tool_input: {} }), 2002)), [['one', 'decided-in-app']]);
  });

  test('a new prompt, the end of the turn and a stop end an open question', () => {
    for (const name of ['UserPromptSubmit', 'Stop', 'Interrupt']) {
      const board = new Board();
      hold(board, 'q');
      assert.deepEqual(outcomes(board.apply(event(name), 2000)), [['q', 'decided-in-app']], name);
    }
  });

  const inApp = (board: Board) => {
    const [session] = board.view().sessions;
    return [session?.waitingFor, session?.question];
  };
  const bash = (command: string, agent?: string) =>
    ({ ...asks([]), tool_name: 'Bash', tool_input: { command }, ...(agent ? { agent_id: agent } : {}) }) as PermissionRequestEvent;

  test('one question left to the app stays listed while another stands on the display, and after that was answered', () => {
    const board = new Board();
    for (const [id, q, at] of [['one', color, 1000], ['two', parts, 1001]] as const) {
      board.askUser(asks([q]), at);
      hold(board, id, q, at);
    }
    assert.deepEqual(inApp(board), [null, null], 'both stand on the display');
    board.settle('one', 'handed-to-app', 2000);
    assert.deepEqual(inApp(board), ['question', 'Which colour?']);
    send(board, 'two', 0, 3000, parts);
    board.apply(ran([parts], { 'Which parts?': 'Light' }), 3010);
    assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['waiting', 'question', 'Which colour?']);
    board.apply(ran([color], { 'Which colour?': 'Red' }), 4000);
    assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['working', null, null]);
  });

  test('a question in the app outlasts a permission allowed here and other tools; the end of the turn takes it away', () => {
    const board = new Board();
    board.askUser(asks([color]), 1000);
    board.addPermission('p', bash('ls'), 1001, 60_000);
    assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['permission', 'question', 'Which colour?']);
    board.settle('p', 'allowed', 2000);
    board.apply(event('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }), 2100);
    assert.deepEqual(inApp(board), ['question', 'Which colour?']);
    board.apply(event('Stop'), 3000);
    assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['done', null, null]);
  });

  test("a subagent's permission in the app is listed next to a question on the display", () => {
    const board = new Board();
    hold(board, 'q');
    board.addPermission('p', bash('ls', 'sub-1'), 1001, 60_000);
    board.settle('p', 'timed-out', 2000);
    assert.deepEqual(inApp(board), ['permission', null]);
    assert.equal(card(board, 'q')?.outcome, null);
  });

  test("a subagent's question ends with its own tool, not with the main agent's", () => {
    const board = new Board();
    board.askUser({ ...asks([color]), agent_id: 'sub-1' }, 1000);
    board.apply(event('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' } }), 1500);
    assert.deepEqual(inApp(board), ['question', 'Which colour?']);
    board.apply({ ...ran([color], { 'Which colour?': 'Red' }), agent_id: 'sub-1' } as HookEvent, 2000);
    assert.deepEqual(inApp(board), [null, null]);
  });

  test('the question tool failed after an answer was sent: nobody knows, so it is not answered', () => {
    const board = new Board();
    hold(board, 'q');
    send(board, 'q', 1, 2000);
    const failed = event('PostToolUseFailure', { tool_name: 'AskUserQuestion', tool_input: { questions: [color], answers: { 'Which colour?': 'Blue' } } });
    assert.deepEqual(outcomes(board.apply(failed, 2030)), [['q', 'answer-unconfirmed']]);
    assert.equal(board.unconfirmed('q', 7000), false, 'told once');
  });

  const read = event('PostToolUse', { tool_name: 'Read', tool_input: {} });

  test('never confirmed, or Claude Code hung up: listed until the agent goes on, and asked again it is a new one', () => {
    const ends: Array<(board: Board) => boolean> = [
      (board) => {
        send(board, 'q', 1, 2000);
        return board.unconfirmed('q', 7000);
      },
      (board) => board.hungUp('q', 7000),
    ];
    for (const end of ends) {
      for (const next of [read, event('UserPromptSubmit')]) {
        const board = new Board();
        board.askUser(asks([color]), 999);
        hold(board, 'q');
        assert.ok(end(board));
        assert.deepEqual(inApp(board), ['question', 'Which colour?']);
        board.apply(next, 8000);
        assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['working', null, null]);
      }
      const board = new Board();
      board.askUser(asks([color]), 999);
      hold(board, 'q');
      end(board);
      assert.equal(board.asksAgain(asks([color])), false);
      board.askUser(asks([color]), 8000);
      hold(board, 'again', color, 8001);
      board.apply(ran([color], { 'Which colour?': 'Red' }), 9000);
      assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['working', null, null], 'answered once, it is over');
    }
  });

  test('a tool that ran next to the question ends neither it nor another one', () => {
    const board = new Board();
    for (const [id, q] of [['one', color], ['two', parts]] as const) {
      board.askUser(asks([q]), 1000);
      hold(board, id, q);
    }
    board.settle('two', 'handed-to-app', 1500);
    send(board, 'one', 1, 2000);
    board.apply(read, 2010);
    assert.deepEqual(outcomes(board.apply(ran([color], { 'Which colour?': 'Blue' }), 2030)), [['one', 'answered']]);
    assert.deepEqual(inApp(board), ['question', 'Which parts?']);
  });

  test("a notification that asks for input next to the main agent's own card adds nothing", () => {
    const board = new Board();
    board.addPermission('p', bash('ls'), 1000, 60_000);
    board.apply(event('Notification', { notification_type: 'agent_needs_input' }), 2000);
    assert.deepEqual([board.view().sessions[0]?.status, ...inApp(board)], ['permission', null, null]);
  });

  test('the same question asked twice at once: the second is told, and one stays open when one was answered', () => {
    const board = new Board();
    board.askUser(asks([color]), 1000);
    assert.equal(board.asksAgain(asks([color])), false, 'the other hook for the same question');
    hold(board, 'q');
    assert.equal(board.asksAgain(asks([color])), true);
    assert.equal(board.asksAgain(asks([parts])), false);
    board.askUser(asks([color]), 1500);
    assert.deepEqual(inApp(board), ['question', 'Which colour?'], 'the second one waits in the app');
    board.apply(ran([color], { 'Which colour?': 'Red' }), 2000);
    assert.deepEqual(inApp(board), ['question', 'Which colour?']);
    board.apply(ran([color], { 'Which colour?': 'Red' }), 2500);
    assert.deepEqual(inApp(board), [null, null]);
    assert.equal(board.asksAgain(asks([color])), false, 'asked again later it is a new one');
  });

  test('permissions stand above questions, whenever they came', () => {
    const board = new Board();
    hold(board, 'q1');
    board.addPermission('p1', bash('ls'), 2000, 60_000);
    hold(board, 'q2', parts, 3000);
    board.addPermission('p2', bash('pwd'), 4000, 60_000);
    assert.deepEqual(board.view().permissions.map((p) => p.id), ['p1', 'p2', 'q1', 'q2']);
  });

  test('of two equal commands, the one allowed on the display uses up its own PostToolUse', () => {
    const board = new Board();
    const bash = { ...asks([]), tool_name: 'Bash', tool_input: { command: 'npm test' } };
    const done = event('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } });
    board.addPermission('older', bash, 1000, 60_000);
    board.addPermission('newer', bash, 1001, 60_000);
    board.settle('newer', 'allowed', 1500);
    assert.deepEqual(board.apply(done, 2000), [], 'it was the one allowed here');
    assert.equal(card(board, 'older')?.outcome, null);
    assert.deepEqual(outcomes(board.apply(done, 2500)), [['older', 'decided-in-app']]);
  });

  test('an allowed command whose end never came is forgotten after ten minutes', () => {
    const board = new Board();
    board.addPermission('first', bash('npm test'), 1000, 60_000);
    board.settle('first', 'allowed', 1500);
    const later = 1500 + 10 * 60_000;
    board.addPermission('second', bash('npm test'), later, 60_000);
    assert.deepEqual(outcomes(board.apply(event('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }), later + 100)), [['second', 'decided-in-app']]);
  });

  test('an allowed command whose end never came is forgotten with the turn', () => {
    const board = new Board();
    const bash = { ...asks([]), tool_name: 'Bash', tool_input: { command: 'npm test' } };
    board.addPermission('first', bash, 1000, 60_000);
    board.settle('first', 'allowed', 1500);
    board.apply(event('Stop'), 2000);
    board.addPermission('second', bash, 3000, 60_000);
    assert.deepEqual(outcomes(board.apply(event('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' } }), 4000)), [['second', 'decided-in-app']]);
  });
});

test('the card says what an answer means in each mode, as a warning where requests pass Stellwerk by', () => {
  for (const lang of ['en', 'de'] as const) {
    const { texts } = pickTexts([lang]);
    const notes = texts.answerNote;
    for (const [mode, text, tone] of [
      ['default', notes.asks(texts.modes.default.short), 'neutral'],
      ['plan', notes.asks(texts.modes.plan.short), 'neutral'],
      ['dontAsk', notes.free, 'warning'],
      ['auto', notes.auto, 'warning'],
      ['acceptEdits', notes.free, 'warning'],
      ['bypassPermissions', notes.free, 'warning'],
      [null, notes.free, 'warning'],
    ] as const) {
      const note = answerNote(mode, texts);
      assert.deepEqual([note.text, note.tone], [text, tone], `${lang} ${mode}`);
    }
  }
});

test('the last decisions name a question by its text', () => {
  assert.equal(decisionWhat('AskUserQuestion', { questions: [color] }, null), 'Which colour?');
  assert.equal(decisionWhat('AskUserQuestion', { questions: 'x' }, null), '');
});
