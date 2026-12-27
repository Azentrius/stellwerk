// The cards of permission requests in a real Edge at the display's 1920×720: for every kind of tool, with a short
// and a long input, alone and with a second card below, all of the input stands in one box, the buttons are wholly
// in view, and Allow waits until the end of the box was in view; characters that hide or turn text are written
// out wherever a session's data shows, and a command keeps its order; a finger and the line below the box read on;
// a decided card keeps its place and its height, and a tap on a card in the moment it moves up does nothing.
// Isolated hubs with made-up tokens; nothing goes online. Needs the display built (npm run build) and Edge.
//
// Usage: node tools/check-cards.ts [folder for screenshots]
//
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { displayKey, displayStartPage, startHub } from '../src/hub/hub.ts';
import { check, openEdge, pause, until, type Edge } from './edge.ts';
import { answerOf, behaviorOf, hook } from './hooks.ts';
import { openDisplay, screenshot, swipe, tap, type Box } from './lists.ts';

const ROOT = path.join(import.meta.dirname, '..');
const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-cards-'));

/** A hub of its own with its start file. A new one is a display without a card that has just ended. */
async function testHub(name: string) {
  const token = randomBytes(32).toString('hex');
  const hub = await startHub({
    // The checks open nothing on this machine.
    open: () => {},
    port: 0,
    token,
    holdMs: 5 * 60_000,
    scale: 1,
    version: 'check',
    sound: false,
    auditFile: path.join(dir, `${name}-audit.jsonl`),
    uiRoot: path.join(ROOT, 'ui'),
    webRoot: path.join(ROOT, 'dist', 'ui'),
    log: () => {},
  });
  if (hub.missingBuild) throw new Error('The display is not built. Run "npm run build" first.');
  const startFile = path.join(dir, `${name}-display.html`);
  fs.writeFileSync(startFile, displayStartPage(hub.port, displayKey(token)));
  return { hub, token, startFile };
}

// ---------- the kinds of tools, each with a short and a long input ----------
const lines = (count: number, text: string) => Array.from({ length: count }, (_, i) => `${text} ${i + 1}`).join('\n');
interface Kind {
  name: string;
  tool: string;
  long: boolean;
  input: Record<string, unknown>;
  server?: string;
}
const FILE = 'C:\\Projects\\shop-api\\src\\orders.ts';
const KINDS: Kind[] = [
  { name: 'a short command', tool: 'Bash', long: false, input: { command: 'npm test', description: 'Run the tests' } },
  { name: 'a long command', tool: 'Bash', long: true, input: { command: lines(40, 'npm run step'), description: 'Run the steps', timeout: 600_000 } },
  { name: 'a short change', tool: 'Edit', long: false, input: { file_path: FILE, old_string: 'const a = 1;', new_string: 'const a = 2;' } },
  { name: 'a long change', tool: 'Edit', long: true, input: { file_path: FILE, old_string: lines(18, 'const before ='), new_string: lines(22, 'const after ='), replace_all: true } },
  { name: 'several changes', tool: 'MultiEdit', long: true, input: { file_path: FILE, edits: [1, 2, 3].map((n) => ({ old_string: lines(6, `before ${n}`), new_string: lines(6, `after ${n}`) })) } },
  { name: 'a long new file', tool: 'Write', long: true, input: { file_path: FILE, content: lines(60, 'export const line =') } },
  { name: 'a page to fetch', tool: 'WebFetch', long: false, input: { url: 'https://example.com/docs/orders', prompt: 'What are the limits?' } },
  { name: 'a short MCP call', tool: 'mcp__tracker__add_comment', long: false, server: 'tracker', input: { issue: 'SHOP-12', body: 'Done.' } },
  { name: 'a long MCP call', tool: 'mcp__tracker__add_comment', long: true, server: 'issue-tracker', input: { issue: 'SHOP-12', body: 'Done.', fields: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`field_${i + 1}`, `value ${i + 1}`])) } },
];
/** Every text of an input, however deep it lies. */
const textsOf = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : typeof value === 'number' ? [String(value)] : value && typeof value === 'object' ? Object.values(value).flatMap(textsOf) : [];

interface CardLook {
  /** The buttons lie wholly in the column's view, uncovered, and the card is no higher than the column. */
  buttons: boolean;
  fits: boolean;
  allowOff: boolean;
  othersOff: boolean;
  /** The box holds more below what it shows. */
  below: number;
  more: Box | null;
  /** The last of the input's text lies in the box's view. */
  endInView: boolean;
  text: string;
  tool: string;
}

let edge: Edge | null = null;
const hubs: Array<Awaited<ReturnType<typeof testHub>>> = [];
try {
  edge = await openEdge(path.join(dir, 'profile'));
  const browser = edge;
  /** The card of a session, scrolled into view as far as the column needs for its buttons. */
  const look = (session: string) =>
    browser.call<CardLook | null>(
      `(name) => {
      const card = [...document.querySelectorAll('.card')].find((c) => c.querySelector('.card__name').textContent === name);
      if (!card) return null;
      const list = document.querySelector('#waiting-list');
      card.scrollIntoView({ block: 'nearest' });
      const view = list.getBoundingClientRect();
      const allow = card.querySelector('[data-decision="allow"]');
      const buttons = [...card.querySelectorAll('[data-decision]')];
      const inView = (node) => {
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.top >= view.top - 0.5 && r.bottom <= Math.min(innerHeight, view.bottom) + 0.5 && hit !== null && node.contains(hit);
      };
      const box = card.querySelector('.input');
      const more = card.querySelector('.card__more');
      const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let last = null;
      while (texts.nextNode()) if (texts.currentNode.data.trim()) last = texts.currentNode;
      const end = document.createRange();
      end.setStart(last, last.data.length - 1);
      end.setEnd(last, last.data.length);
      const area = box.getBoundingClientRect();
      const m = more.getBoundingClientRect();
      return {
        buttons: buttons.length === 3 && buttons.every(inView),
        fits: card.getBoundingClientRect().height <= view.height + 0.5,
        allowOff: allow.disabled,
        othersOff: buttons.some((b) => b !== allow && b.disabled),
        below: box.scrollHeight - box.clientHeight - box.scrollTop,
        more: more.checkVisibility({ visibilityProperty: true }) ? { top: m.top, bottom: m.bottom, left: m.left, right: m.right } : null,
        endInView: end.getBoundingClientRect().bottom <= area.bottom + 0.5 && end.getBoundingClientRect().top >= area.top - 0.5,
        text: box.textContent,
        tool: card.querySelector('.card__tool').textContent,
      };
    }`,
      session,
    );

  for (const [i, kind] of KINDS.entries()) {
    const own = await testHub(`kind-${i}`);
    hubs.push(own);
    await openDisplay(browser, own.startFile);
    const request = (session: string) => {
      const reply = hook(own.hub.port, own.token, session, {
        hook_event_name: 'PermissionRequest',
        session_title: session,
        tool_name: kind.tool,
        tool_input: kind.input,
        ...(kind.server ? { mcp_server: { name: kind.server } } : {}),
      });
      reply.catch(() => '');
      return reply;
    };
    /** The card once it is laid out: its buttons as they should be for what it holds. */
    const settledLook = async (session: string) => {
      await until(`the card of ${session} shows`, () => look(session));
      await pause(250);
      return (await look(session))!;
    };
    /** Taps on the line below the box until its end was in view; Allow must stay off until then. */
    const readOn = async (session: string, first: CardLook) => {
      let now = first;
      let early = !now.allowOff;
      for (let part = 0; part < 30 && now.more; part++) {
        await tap(browser, (now.more.left + now.more.right) / 2, (now.more.top + now.more.bottom) / 2);
        await pause(80);
        now = (await look(session))!;
        if (!now.allowOff && !now.endInView) early = true;
      }
      return { now, early };
    };
    void request('First');
    let first = await settledLook('First');
    await screenshot(browser, shots, `kind-${i}`);
    check(first.buttons && first.fits, `${kind.name}: the buttons are wholly in view`);
    const missing = textsOf(kind.input).filter((text) => !first.text.includes(text));
    check(missing.length === 0, `${kind.name}: all of its input stands in the box${missing.length > 0 ? `, but not "${missing[0]}"` : ''}`);
    check(first.tool.includes(kind.tool.split('__').at(-1)!) && (!kind.server || first.tool.includes(kind.server)), `${kind.name}: the card names the tool ("${first.tool}")`);
    check(first.allowOff === kind.long && !first.othersOff && first.below > 4 === kind.long, `${kind.name}: Allow is ${kind.long ? 'off, the box goes on' : 'on, the box shows all of it'}`);
    if (kind.long) {
      const read = await readOn('First', first);
      first = read.now;
      check(!read.early && !first.allowOff && first.endInView && first.buttons, `${kind.name}: read to its end, and only then, Allow is on`);
    }
    // A second card below: the first gives way a little, and both can be read and pressed.
    void request('Second');
    const second = await settledLook('Second');
    check(second.buttons && second.fits && second.allowOff === kind.long, `${kind.name}, a second card: its buttons are wholly in view as well, Allow ${kind.long ? 'off' : 'on'}`);
    first = (await look('First'))!;
    check(first.buttons && first.fits, `${kind.name}, with a second card: so are those of the first`);
    if (kind.long) check(first.endInView && !first.allowOff, `${kind.name}: a little lower now, the first still shows its end`);
    if (i === 1) await screenshot(browser, shots, 'two-cards');
  }

  // The rest on a hub of its own.
  const main = await testHub('main');
  hubs.push(main);
  await openDisplay(browser, main.startFile);

  // ---------- characters that hide or turn text are written out, wherever they come from ----------
  const turned = '\u202eturned\u202c\u200b';
  const odd = { session_title: `Title ${turned}`, cwd: `C:\\Projects\\odd ${turned}` };
  await hook(main.hub.port, main.token, 'odd-02', { ...odd, hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: `Which ${turned}?` }] } });
  const command = `echo \u05d0 \u05d1 c ${turned}`;
  const oddCard = hook(main.hub.port, main.token, 'odd-01', {
    ...odd,
    hook_event_name: 'PermissionRequest',
    tool_name: 'Bash',
    tool_input: { command, description: `Says ${turned}`, [`key ${turned}`]: turned },
  });
  const oddShown = await until('the odd card shows', () =>
    browser.call<{ code: string; label: string; ordered: boolean; hidden: number; written: number } | null>(`() => {
      const pre = [...document.querySelectorAll('.card .code')].find((c) => c.textContent.startsWith('echo \u05d0'));
      if (!pre) return null;
      const lefts = [...pre.textContent.slice(0, 10)].map((_, i) => {
        const range = document.createRange();
        range.setStart(pre.firstChild, i);
        range.setEnd(pre.firstChild, i + 1);
        return range.getBoundingClientRect().left;
      });
      const all = [document.body.textContent, ...[...document.querySelectorAll('[title], [aria-label]')].flatMap((e) => [e.title, e.getAttribute('aria-label') ?? ''])].join(' ');
      return {
        code: pre.textContent,
        label: pre.closest('.card').querySelector('.input__hidden')?.textContent ?? '',
        ordered: lefts.every((left, i) => i === 0 || left > lefts[i - 1]),
        hidden: (all.match(/[\u200b\u202a-\u202e]/g) ?? []).length,
        written: (all.match(/‹U\\+202E›/g) ?? []).length,
      };
    }`),
  );
  check(oddShown.code === 'echo \u05d0 \u05d1 c ‹U+202E›turned‹U+202C›‹U+200B›' && oddShown.label !== '', `a command's hidden characters are written out, and a label says so ("${oddShown.label}")`);
  check(oddShown.ordered, 'its characters stand in the order they were sent, also in a script written from right to left');
  check(oddShown.hidden === 0 && oddShown.written >= 8, `none is left in the page, titles, projects, questions and tooltips included (${oddShown.written} written out)`);
  await screenshot(browser, shots, 'hidden-characters');
  void oddCard.catch(() => '');

  // ---------- a command longer than its box: Allow waits until its end was in view ----------
  // What still waits goes first, so the next cards stand on top.
  for (const p of main.hub.board.view().permissions) await hook(main.hub.port, main.token, p.sessionId, { hook_event_name: 'Stop' });
  await until('the decided cards are gone', () => browser.evaluate<boolean>("document.querySelectorAll('.card').length === 0"));
  await browser.evaluate("document.querySelector('#waiting-list').scrollTop = 0");
  const ask = (session: string, command: string) =>
    hook(main.hub.port, main.token, session, { hook_event_name: 'PermissionRequest', session_title: session, tool_name: 'Bash', tool_input: { command } });
  interface CardState {
    allow: Box;
    seen: boolean;
    off: string;
    fades: boolean;
    more: Box | null;
    outcome: string;
    top: number;
    end: number;
    box: Box;
  }
  const cardOf = (name: string) =>
    browser.call<CardState | null>(
      `(name) => {
      const card = [...document.querySelectorAll('.card')].find((c) => c.querySelector('.card__name').textContent === name);
      if (!card) return null;
      const box = (node) => { const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const seen = (node) => node.checkVisibility({ visibilityProperty: true });
      const code = card.querySelector('.input');
      const allow = card.querySelector('[data-decision="allow"]');
      const more = card.querySelector('.card__more');
      return {
        allow: box(allow),
        seen: seen(allow),
        off: [...card.querySelectorAll('[data-decision]')].filter((b) => b.disabled).map((b) => b.dataset.decision).join(),
        fades: getComputedStyle(code).maskImage !== 'none',
        more: seen(more) ? box(more) : null,
        outcome: card.querySelector('.card__outcome').textContent,
        top: code.scrollTop,
        end: code.scrollHeight - code.clientHeight,
        box: box(code),
      };
    }`,
      name,
    );
  const tapOn = (b: Box) => tap(browser, (b.left + b.right) / 2, (b.top + b.bottom) / 2);
  const long = ask('Long command', `npm test${'\n'.repeat(30)}npm run publish-all`);
  let lengthy = await until('the long command shows', () => cardOf('Long command'));
  await pause(800);
  const startedAt = lengthy.allow.top;
  check(lengthy.end > 100 && lengthy.fades && lengthy.more !== null && lengthy.off === 'allow', `a command longer than its box fades out, says that it goes on, and only Allow is off (${Math.round(lengthy.end)} px below, off: ${lengthy.off})`);
  await screenshot(browser, shots, 'long-command');
  await tapOn(lengthy.allow);
  await pause(300);
  check(main.hub.board.pendingCount() === 1, 'a tap on the Allow that is off does nothing');
  await swipe(browser, 60)({ x: (lengthy.box.left + lengthy.box.right) / 2, y: (lengthy.box.top + lengthy.box.bottom) / 2 });
  lengthy = await until('a finger scrolls the command', async () => {
    const now = await cardOf('Long command');
    return now && now.top > 0 ? now : null;
  });
  check(lengthy.off === 'allow', `a finger scrolls the command (${Math.round(lengthy.top)} px); before its end Allow stays off`);
  let parts = 0;
  while (lengthy.more && parts < 20) {
    await tapOn(lengthy.more);
    await pause(150);
    lengthy = (await cardOf('Long command'))!;
    parts++;
  }
  check(parts > 1 && lengthy.off === '' && !lengthy.fades && lengthy.top >= lengthy.end - 4, `taps on the line below show the rest part by part (${parts}); with its end in view Allow is on`);
  check(Math.abs(lengthy.allow.top - startedAt) < 1, 'the buttons stayed in place');
  await screenshot(browser, shots, 'long-command-read');
  await tapOn(lengthy.allow);
  check(behaviorOf(await answerOf(long, 'the tap on Allow')) === 'allow', 'and a tap on it allows');

  // ---------- a card that ends keeps its place; one that moves up takes no tap in that moment ----------
  await until('the allowed card is gone', async () => (await cardOf('Long command')) === null);
  const upper = ask('Upper card', 'npm run upper');
  await until('the upper card shows', () => cardOf('Upper card'));
  const lower = ask('Lower card', 'npm run lower');
  await until('the lower card shows', () => cardOf('Lower card'));
  const lowerAt = (await cardOf('Lower card'))!.allow.top;
  const upperAt = (await cardOf('Upper card'))!.allow.top;
  // The moment the upper card goes, a finger comes down where its Allow was.
  await browser.evaluate(`(() => {
    const queue = document.querySelector('#queue');
    const name = (card) => card?.querySelector('.card__name').textContent;
    new MutationObserver((_, observer) => {
      if (name(queue.firstElementChild) !== 'Lower card') return;
      observer.disconnect();
      const allow = queue.firstElementChild.querySelector('[data-decision="allow"]');
      window.__pressed = { off: allow.disabled, top: allow.getBoundingClientRect().top };
      allow.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      allow.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    }).observe(queue, { childList: true });
  })()`);
  await hook(main.hub.port, main.token, 'Upper card', { hook_event_name: 'Stop' });
  const ended = await until('the upper card ends', async () => {
    const now = await cardOf('Upper card');
    return now?.outcome ? now : null;
  });
  check(!ended.seen && Math.abs((await cardOf('Lower card'))!.allow.top - lowerAt) < 1, `a card that ends says so in place of its buttons ("${ended.outcome}"), and the one below does not move`);
  await screenshot(browser, shots, 'card-ended');
  const pressed = await until('the ended card goes', () => browser.evaluate<{ off: boolean; top: number } | null>('window.__pressed ?? null'));
  check(!pressed.off && Math.abs(pressed.top - upperAt) < 1, 'when it goes, the next Allow stands where its own was');
  const tooSoon = await browser.evaluate<string>("document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent");
  await pause(300);
  check(main.hub.board.pendingCount() === 1 && tooSoon !== '', `a tap in that moment decides nothing, and the display says so ("${tooSoon}")`);
  await pause(500);
  await tapOn((await cardOf('Lower card'))!.allow);
  check(behaviorOf(await answerOf(lower, 'the second tap')) === 'allow', 'the next tap allows');
  void upper.catch(() => '');
} finally {
  await edge?.close();
  await Promise.all(hubs.map(({ hub }) => hub.close()));
  await pause(500);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('Card check passed.');
