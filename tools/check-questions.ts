// Questions of an agent on the display in a real Edge at 1920x720: every text of a card can be reached and
// read, also with four long questions; nothing is picked beforehand; Send waits for an answer to each; a
// finger and the keyboard pick, a finger that scrolls picks nothing; what goes back is exactly what was
// picked; how the card ends when the answer is confirmed, is not, or the app was faster. An isolated hub with
// a made-up token; nothing goes online. Needs the display built (npm run build) and Edge.
//
// Usage: node tools/check-questions.ts [folder for screenshots]
//
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { QUESTION_HOOK_PATH } from '../src/config.ts';
import { displayKey, displayStartPage, startHub } from '../src/hub/hub.ts';
import { check, openEdge, pause, until, type Edge } from './edge.ts';
import { answerOf, hook } from './hooks.ts';
import { openDisplay, press, screenshot, swipe, tap, type Box } from './lists.ts';

const ROOT = path.join(import.meta.dirname, '..');
const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;
/** A card that came or moved takes no tap for 0.6 s. */
const STEADY = 800;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-questions-'));
const token = randomBytes(32).toString('hex');
const hub = await startHub({
  open: () => {},
  port: 0,
  token,
  holdMs: 60_000,
  confirmMs: 1500,
  scale: 1,
  version: 'check',
  sound: false,
  auditFile: path.join(dir, 'audit.jsonl'),
  uiRoot: path.join(ROOT, 'ui'),
  webRoot: path.join(ROOT, 'dist', 'ui'),
  log: () => {},
});
if (hub.missingBuild) throw new Error('The display is not built. Run "npm run build" first.');
const startFile = path.join(dir, 'display.html');
fs.writeFileSync(startFile, displayStartPage(hub.port, displayKey(token)));

interface Asked {
  question: string;
  header: string;
  multiSelect: boolean;
  options: Array<{ label: string; description: string }>;
}
const COLOR: Asked = {
  question: 'Which colour should the frame have?',
  header: 'Colour',
  multiSelect: false,
  options: [
    { label: 'Red', description: 'As on the last model' },
    { label: 'Blue', description: 'New this year' },
  ],
};
const PARTS: Asked = {
  question: 'Which parts are fitted?',
  header: 'Parts',
  multiSelect: true,
  options: [
    { label: 'Light', description: 'Front and rear' },
    { label: 'Battery', description: '500 Wh' },
    { label: 'Rack', description: '' },
  ],
};

/** The event as the app sends it: to the hook for every event, which answers at once, and to the one for questions. */
async function ask(session: string, questions: Asked[], mode = 'default'): Promise<{ own: Promise<string> }> {
  const app = { 'X-Stellwerk-App-Session': `local_check-${session}` };
  const body = { hook_event_name: 'PermissionRequest', session_title: session, tool_name: 'AskUserQuestion', tool_input: { questions }, permission_mode: mode };
  const own = hook(hub.port, token, session, body, app, QUESTION_HOOK_PATH);
  own.catch(() => {});
  const empty = await hook(hub.port, token, session, body, app);
  if (empty !== '') throw new Error('FAILED: the hook for every event answers a question');
  // In an object: awaiting the promise itself would wait for the answer.
  return { own };
}
const ran = (session: string, questions: Asked[], answers: Record<string, string>) =>
  hook(hub.port, token, session, { hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: { questions, answers } });
const answersIn = (reply: string) =>
  (JSON.parse(reply) as { hookSpecificOutput: { decision: { updatedInput: { answers: Record<string, string> } } } }).hookSpecificOutput.decision.updatedInput.answers;

interface CardState {
  text: string;
  options: Array<{ label: string; box: Box; pressed: boolean; off: boolean }>;
  send: { box: Box; off: boolean; filled: boolean };
  app: Box;
  note: { text: string; warning: boolean };
  outcome: string;
  boxes: number;
  wide: number;
}

let edge: Edge | null = null;
try {
  edge = await openEdge(path.join(dir, 'profile'));
  const browser = edge;
  await openDisplay(browser, startFile);
  await until('the display is signed in', () => browser.evaluate<boolean>("document.querySelector('#queue') !== null"));

  const card = (name: string) =>
    browser.call<CardState | null>(
      `(name) => {
      const card = [...document.querySelectorAll('.card')].find((c) => c.querySelector('.card__name').textContent === name);
      if (!card) return null;
      const box = (node) => { const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const send = card.querySelector('[data-decision="answer"]');
      return {
        text: card.textContent,
        options: [...card.querySelectorAll('.option')].map((o) => ({
          label: o.querySelector('.option__label').textContent, box: box(o), pressed: o.getAttribute('aria-pressed') === 'true', off: o.disabled,
        })),
        send: { box: box(send), off: send.disabled, filled: send.classList.contains('az-btn--primary') },
        app: box(card.querySelector('[data-decision="app"]')),
        note: { text: card.querySelector('.card__note').textContent, warning: card.querySelector('.card__note .az-label--warning') !== null },
        outcome: card.querySelector('.card__outcome').textContent,
        boxes: [...card.querySelectorAll('*')].filter((n) => n.scrollHeight - n.clientHeight > 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)).length,
        wide: [...card.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > card.getBoundingClientRect().right + 1).length,
      };
    }`,
      name,
    );
  const shown = (name: string) => until(`${name} shows`, () => card(name));
  const intoView = async (selector: string, name: string) => {
    await browser.call(
      `(name, selector) => [...document.querySelectorAll('.card')].find((c) => c.querySelector('.card__name').textContent === name).querySelector(selector).scrollIntoView({ block: 'center' })`,
      name,
      selector,
    );
    await pause(150);
  };
  const tapOn = (b: Box) => tap(browser, (b.left + b.right) / 2, (b.top + b.bottom) / 2);
  const picked = async (name: string) => (await card(name))!.options.filter((o) => o.pressed).map((o) => o.label).join();
  const untilPicked = (name: string, labels: string) => until(`${labels || 'nothing'} is picked`, async () => (await picked(name)) === labels);

  // ---------- one question: what stands on the card, a tap picks, Send sends ----------
  let { own } = await ask('one', [COLOR]);
  let now = await shown('one');
  await pause(STEADY);
  now = (await card('one'))!;
  check(
    [COLOR.header, COLOR.question, ...COLOR.options.flatMap((o) => [o.label, o.description])].every((text) => now.text.includes(text)),
    'the card has the question, its header and every answer with its description',
  );
  check(!(await browser.evaluate<boolean>("document.querySelector('.card--question [data-decision=allow], .card--question [data-decision=deny]') !== null")), 'and neither Allow nor Deny');
  check(now.options.every((o) => !o.pressed && !o.off) && now.send.off && now.send.filled, 'nothing is picked, and Send is off');
  check(!now.note.warning && now.note.text !== '', `where the agent asks first, the note is no warning ("${now.note.text}")`);
  check(now.options.every((o) => o.box.bottom - o.box.top >= 44 && o.box.right - o.box.left > 300), 'an answer is a wide row a finger can hit');
  await screenshot(browser, shots, 'question');
  await tapOn(now.send.box);
  await pause(200);
  check(hub.board.pendingCount() === 1, 'a tap on the Send that is off sends nothing');
  await tapOn(now.options[0]!.box);
  await untilPicked('one', 'Red');
  await tapOn(now.options[1]!.box);
  await untilPicked('one', 'Blue');
  check(!(await card('one'))!.send.off, 'a tap picks an answer, another one instead of it, and Send is on');
  await screenshot(browser, shots, 'question-picked');
  await tapOn(now.send.box);
  const answers = answersIn(await answerOf(own, 'the tap on Send'));
  check(JSON.stringify(answers) === '{"Which colour should the frame have?":"Blue"}', `Send sends what was picked (${JSON.stringify(answers)})`);
  const sent = await until('the card says it was sent', async () => (await card('one'))?.outcome || null);
  await ran('one', [COLOR], answers);
  const done = await until('the card says it was answered', async () => {
    const outcome = (await card('one'))?.outcome;
    return outcome && outcome !== sent ? outcome : null;
  });
  check((await picked('one')) === 'Blue', `"${sent}", then "${done}" once Claude Code confirmed it, with the answer still marked`);
  await screenshot(browser, shots, 'question-answered');

  // ---------- several answers, the keyboard, and an answer nothing confirms ----------
  await until('the card is gone', async () => (await card('one')) === null);
  ({ own } = await ask('two', [COLOR, PARTS], 'auto'));
  await shown('two');
  await pause(STEADY);
  now = (await card('two'))!;
  check(now.note.warning && /auto|Auto/.test(now.note.text), `in auto mode the note warns ("${now.note.text}")`);
  await browser.evaluate("document.querySelector('.option').focus()");
  const SPACE = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 };
  const space = async () => {
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', ...SPACE, text: ' ', unmodifiedText: ' ' });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', ...SPACE });
  };
  await space();
  await untilPicked('two', 'Red');
  check((await card('two'))!.send.off, 'with one of two questions answered Send stays off');
  // Tab: Blue, Light, Battery, Rack, Send.
  for (let i = 0; i < 2; i++) await press(browser, 'Tab', 9);
  await press(browser, 'Enter', 13, '\r');
  await untilPicked('two', 'Red,Light');
  await press(browser, 'Tab', 9);
  await space();
  await untilPicked('two', 'Red,Light,Battery');
  await press(browser, 'Tab', 9);
  await press(browser, 'Enter', 13, '\r');
  await untilPicked('two', 'Red,Light,Battery,Rack');
  await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  await space();
  await untilPicked('two', 'Red,Light,Rack');
  check(true, 'the keyboard picks with Space and Enter; where several are allowed a second press takes one back');
  // The tap is lost with the connection: once it is back, the card can be used again, with what was picked.
  await browser.evaluate('window.__send = WebSocket.prototype.send; WebSocket.prototype.send = function () { WebSocket.prototype.send = window.__send; this.close(); }; 0');
  await intoView('[data-decision="answer"]', 'two');
  await pause(STEADY);
  await tapOn((await card('two'))!.send.box);
  await until('the connection is lost', async () => browser.evaluate<boolean>('WebSocket.prototype.send === window.__send'));
  await until('Send is on again', async () => (await card('two'))?.send.off === false, 20_000);
  check(hub.board.pendingCount() === 1 && (await picked('two')) === 'Red,Light,Rack', 'a tap lost with the connection locks nothing: Send is on again, and what was picked is still there');
  await browser.evaluate("[...document.querySelectorAll('.option')].at(-1).previousElementSibling.focus({ preventScroll: true })");
  await intoView('[data-decision="answer"]', 'two');
  await pause(STEADY);
  await screenshot(browser, shots, 'questions-several');
  for (let i = 0; i < 2; i++) await press(browser, 'Tab', 9);
  await press(browser, 'Enter', 13, '\r');
  const several = answersIn(await answerOf(own, 'Enter on Send'));
  check(several[PARTS.question] === 'Light, Rack' && several[COLOR.question] === 'Red', `Enter on Send sends them (${JSON.stringify(several)})`);
  const first = await until('the card says it was sent', async () => (await card('two'))?.outcome || null);
  const unsure = await until('the card says it is not confirmed', async () => {
    const outcome = (await card('two'))?.outcome;
    return outcome && outcome !== first ? outcome : null;
  });
  const waits = await until('the session waits in the app', () => browser.evaluate<string | null>("document.querySelector('#answers .entry')?.textContent ?? null"));
  check(unsure !== done && waits.includes(COLOR.question), `without a word from Claude Code it says "${unsure}", and the question stands among those to answer in the app`);
  await screenshot(browser, shots, 'question-unconfirmed');
  await hook(hub.port, token, 'two', { hook_event_name: 'Stop' });

  // ---------- four long questions: all of it can be read, a finger that scrolls picks nothing ----------
  await until('the card is gone', async () => (await card('two')) === null);
  const long: Asked[] = [1, 2, 3, 4].map((n) => ({
    question: `Question ${n}: ${'which of these ways should the import of the price lists take, given what the last run showed? '.repeat(3)}End of question ${n}.`,
    header: `Import ${n}`,
    multiSelect: n % 2 === 0,
    options: [1, 2, 3, 4].map((m) => ({ label: `Way ${n}.${m}`, description: `${'It keeps the rows that have a price and names the others in the log. '.repeat(2)}End of ${n}.${m}. ${m === 4 ? 'x'.repeat(200) : ''}` })),
  }));
  ({ own } = await ask('long', long, 'acceptEdits'));
  await shown('long');
  await pause(STEADY);
  now = (await card('long'))!;
  check(now.boxes === 0 && now.wide === 0, 'four long questions have no box that scrolls inside the card, and nothing is cut off at its side');
  check(now.send.box.top > 720, `Send stands below all of it (at ${Math.round(now.send.box.top)} px of 720)`);
  check(now.note.warning, `where edits pass by, the note warns ("${now.note.text}")`);
  await screenshot(browser, shots, 'questions-long');
  /** Every text whose end is in view now. */
  const read = new Set<string>();
  const look = async () => {
    const seen = await browser.evaluate<string[]>(`[...document.querySelectorAll('.card--question :is(.question__text, .option__label, .option__description, .card__note)')].filter((n) => {
      const r = n.getBoundingClientRect(); const list = document.querySelector('#waiting-list').getBoundingClientRect();
      const y = Math.min(r.bottom - 2, list.bottom - 2);
      return r.bottom <= list.bottom + 1 && r.bottom > list.top && n.contains(document.elementFromPoint(r.left + 4, y));
    }).map((n) => n.textContent)`);
    for (const text of seen) read.add(text);
  };
  await look();
  const target = now.options[0]!.box;
  await swipe(browser, 300)({ x: (target.left + target.right) / 2, y: 400 });
  await pause(400);
  const scrolled = (await card('long'))!;
  check(scrolled.options[0]!.box.top < target.top - 100 && (await picked('long')) === '', `a finger drawn over the answers scrolls (${Math.round(target.top - scrolled.options[0]!.box.top)} px) and picks none`);
  for (let step = 0; step < 40; step++) {
    await look();
    if ((await card('long'))!.send.box.bottom <= 720) break;
    await swipe(browser, 250)({ x: (target.left + target.right) / 2, y: 400 });
    await pause(250);
  }
  const wanted = long.flatMap((q) => [q.question, ...q.options.flatMap((o) => [o.label, o.description])]);
  const missing = wanted.filter((text) => !read.has(text));
  check(missing.length === 0, `on the way to Send the end of each of the ${wanted.length} texts was in view${missing.length ? `, but not ${missing.map((m) => m.slice(-30)).join(' | ')}` : ''}`);
  check((await picked('long')) === '', 'and still none is picked');

  // ---------- the app was faster; and left to the app ----------
  await ran('long', long, Object.fromEntries(long.map((q) => [q.question, 'something of my own'])));
  const elsewhere = await until('the card ends', async () => (await card('long'))?.outcome || null);
  check((await answerOf(own, 'the end of the held hook')) === '', `answered in the app, the card says "${elsewhere}", and the hook gets nothing`);
  await until('the card is gone', async () => (await card('long')) === null);
  ({ own } = await ask('last', [{ ...COLOR, question: 'Allow git push?', options: [{ label: 'Allow', description: 'turned \u202ethis way' }, { label: 'Deny', description: '' }] }]));
  await shown('last');
  await pause(STEADY);
  now = (await card('last'))!;
  await screenshot(browser, shots, 'question-like-a-permission');
  const styles = await browser.evaluate<{ options: string[]; buttons: number }>(`({
    options: [...document.querySelectorAll('.option')].map((o) => o.className), buttons: document.querySelectorAll('.option.az-btn, .question .az-btn').length })`);
  check(styles.buttons === 0 && now.options.map((o) => o.label).join() === 'Allow,Deny', 'answers that read "Allow" and "Deny" look like answers, not like the buttons of a permission');
  const hidden = await browser.evaluate<string>("document.querySelector('.card--question .input__hidden')?.textContent ?? ''");
  check(hidden !== '' && now.text.includes('‹U+202E›'), `hidden characters are written out, and a label says so ("${hidden}")`);
  await tapOn(now.options[0]!.box);
  await untilPicked('last', 'Allow');

  // A permission that comes later stands above, with the filled button: a question would hide it for minutes.
  // It pushes the question down, and a finger that comes at that moment must not press what is there now.
  await browser.evaluate(`window.__press = () => {
    const deny = [...document.querySelectorAll('.option')].at(-1);
    deny.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    deny.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  };
  window.__pressed = false;
  new MutationObserver((_, observer) => {
    if (!document.querySelector('[data-decision="allow"]')) return;
    observer.disconnect();
    window.__press();
    window.__pressed = true;
  }).observe(document.body, { childList: true, subtree: true });
  0`);
  const permission = hook(hub.port, token, 'permission', { hook_event_name: 'PermissionRequest', session_title: 'permission', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  const above = await until('the permission shows', () =>
    browser.evaluate<{ first: boolean; filled: string } | null>(`(() => {
      const cards = [...document.querySelectorAll('.card')];
      const allow = document.querySelector('[data-decision="allow"]');
      return allow && { first: cards[0].contains(allow) && cards.length === 2, filled: [...document.querySelectorAll('.card .az-btn--primary')].map((b) => b.dataset.decision).join() };
    })()`),
  );
  await until('the card was pressed as it moved', () => browser.evaluate<boolean>('window.__pressed'));
  check((await picked('last')) === 'Allow', 'a question that has only just moved takes no tap');
  await pause(STEADY);
  await browser.evaluate('window.__press(); 0');
  await untilPicked('last', 'Deny');
  await browser.evaluate("[...document.querySelectorAll('.option')].at(-2).click(); 0");
  await untilPicked('last', 'Allow');
  check(above.first && above.filled === 'allow' && (await picked('last')) === 'Allow', 'a permission that comes later stands above the question and has the filled button; what was picked stays');
  await screenshot(browser, shots, 'permission-above');
  await hook(hub.port, token, 'permission', { hook_event_name: 'Stop' });
  await answerOf(permission, 'the end of the turn');
  await until('the permission is gone', async () => (await card('permission')) === null);
  await pause(STEADY);

  await tapOn((await card('last'))!.app);
  check((await answerOf(own, 'the tap on In the app')) === '', 'left to the app, the hook gets nothing');
  await until('the card ends', async () => (await card('last'))?.outcome || null);
  check((await picked('last')) === '', 'and no answer stays marked, as none was sent');
  await until('the question stands among those to answer in the app', () => browser.evaluate<boolean>("document.querySelector('#answers')?.textContent.includes('Allow git push?') ?? false"));
  check(true, 'and the question stands among those to answer in the app');
  await hook(hub.port, token, 'last', { hook_event_name: 'Stop' });
  await until('the card is gone', async () => (await card('last')) === null);
  ({ own } = await ask('late', [COLOR]));
  await shown('late');
  await pause(STEADY);
  now = (await card('late'))!;
  await tapOn(now.options[1]!.box);
  await untilPicked('late', 'Blue');
  await tapOn(now.send.box);
  await answerOf(own, 'the tap on Send');
  await ran('late', [COLOR], { [COLOR.question]: 'Red' });
  const faster = await until('the card says the app was faster', async () => {
    const state = await card('late');
    return state?.outcome === elsewhere ? state : null;
  });
  check(faster.options.every((o) => !o.pressed), `sent, but the app was faster: "${faster.outcome}", and the answer that did not count is no longer marked`);
} finally {
  await edge?.close();
  await hub.close();
  await pause(500);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('Question check passed.');
