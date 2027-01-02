// The display at a glance in a real Edge at 1920×720: while nothing needs the person, nothing is coloured and no
// number stands at "waiting for you"; eight sessions show without scrolling, each on one row that says its state
// with an icon and its name, and how long from a minute on; a session that comes to its end is newly done, on
// top, and says what it said last, also after the page was loaded again, until somebody taps it; one that asks
// something in the app stands above it and is counted, and so does one whose turn ended at an error, in red with the
// reason until a tap, then in grey. What a row leaves out its details say in words: the
// state, the project, the model, the effort and the mode, and all of a name too long for two lines. Sessions of
// the same name are told apart in the list, on a card and among the answers; a compaction is said
// in grey while it lasts, and the context is empty after it; a session of T3 Code says so in its details and on its
// card, and a tap has the hub open its thread there (the hub here only writes the link down); a session of Cursor
// says in its details that the display cannot tell whether it waits, and offers nothing to open. An isolated hub with a made-up token; the
// answers of GitHub and Uptime Kuma are made up here, nothing goes online. Needs the display built (npm run
// build) and Edge.
//
// Usage: node tools/check-overview.ts [folder for screenshots]
//
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CURSOR_HOOK_PATH } from '../src/config.ts';
import { displayKey, displayStartPage, startHub } from '../src/hub/hub.ts';
import { check, openEdge, pause, until, type Edge } from './edge.ts';
import { hook } from './hooks.ts';
import { openDisplay, screenshot, tap, type Box } from './lists.ts';

const ROOT = path.join(import.meta.dirname, '..');
const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;

const gitHubFetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  const body = url.pathname === '/orgs/example/repos'
    ? [{ name: 'shop-api' }]
    : url.pathname === '/repos/example/shop-api/pulls'
      ? [{ number: 7, title: 'Add a retry', updated_at: new Date().toISOString(), user: { login: 'dev' }, head: { sha: '7'.repeat(40) } }]
      : url.pathname.endsWith('/actions/runs')
        ? { workflow_runs: [{ status: 'completed', conclusion: 'success' }] }
        : { mergeable: true };
  return new Response(JSON.stringify(body), { status: 200 });
}) as typeof fetch;
const kumaFetch = (async () => new Response('# TYPE monitor_status gauge\nmonitor_status{monitor_id="1",monitor_name="Shop",monitor_type="http"} 1\n', { status: 200 })) as typeof fetch;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-overview-'));
const token = randomBytes(32).toString('hex');
const sessionsFile = path.join(dir, 'sessions.json');
const opened: string[] = [];
/** Made-up ids of a T3 Code and of a thread in it. */
const T3_ENVIRONMENT = '0f5b1a52-3c1d-4f0e-9a77-5d2f1c7e8b90';
const T3_THREAD = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
/** How far the hub's clock is put forward, so that nobody has to wait for a minute to pass. */
let ahead = 0;
const hub = await startHub({
  now: () => Date.now() + ahead,
  // What a tap would open, written down here; the check opens nothing on this machine.
  open: (link) => opened.push(link),
  t3Code: { environment: T3_ENVIRONMENT, port: 3773, open: 'app' },
  port: 0,
  token,
  holdMs: 60_000,
  scale: 1,
  version: 'check',
  sound: false,
  auditFile: path.join(dir, 'audit.jsonl'),
  uiRoot: path.join(ROOT, 'ui'),
  webRoot: path.join(ROOT, 'dist', 'ui'),
  log: () => {},
  sessionsFile,
  github: { owner: 'example', token: `github_pat_${'check'.repeat(8)}`, intervalMs: 3_600_000, fetch: gitHubFetch },
  uptimeKuma: { url: 'http://192.0.2.10:3001', key: `uk1_${'check'.repeat(8)}`, intervalMs: 1000, fetch: kumaFetch },
});
if (hub.missingBuild) throw new Error('The display is not built. Run "npm run build" first.');
const startFile = path.join(dir, 'display.html');
fs.writeFileSync(startFile, displayStartPage(hub.port, displayKey(token)));

const SESSIONS = 8;
const name = (n: number) => `Session ${n}`;
const run = (mode: string) => ({ model: 'claude-opus-5-6', effort: { level: 'high' }, permission_mode: mode });
const send = (n: number, body: Record<string, unknown>) => hook(hub.port, token, `overview-${n}`, { session_title: name(n), ...body });

let edge: Edge | null = null;
try {
  // Modes in which the person has to do nothing: none of them is a warning.
  const modes = ['default', 'auto', 'acceptEdits', 'plan'];
  for (let n = 1; n <= SESSIONS; n++) {
    await send(n, { hook_event_name: 'UserPromptSubmit', prompt: 'x', ...run(modes[n % modes.length]!) });
    await send(n, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, ...run(modes[n % modes.length]!) });
  }

  edge = await openEdge(path.join(dir, 'profile'));
  const browser = edge;
  interface Row {
    name: string;
    coloured: string[];
    text: string;
    time: string;
    icon: string;
    height: number;
    whole: boolean;
    box: Box;
    expanded: boolean;
  }
  const seen = () =>
    browser.evaluate<{ rows: Row[]; scrolls: number; waiting: string; status: string[]; hub: boolean; pulls: number; column: string[] }>(`(() => {
      const list = document.querySelector('#agents');
      const area = list.getBoundingClientRect();
      // Labels in a colour other than the neutral one by their words, and a session's icon by its name.
      const coloured = (node) => [...node.querySelectorAll('.az-label, .agent .entry__icon')]
        .filter((n) => /(az-label|entry__icon)--(info|success|warning|danger)/.test(n.className)).map((n) => n.textContent || n.getAttribute('aria-label'));
      return {
        rows: [...list.querySelectorAll('.agent')].map((n) => {
          const r = n.getBoundingClientRect();
          return {
            name: n.querySelector('.entry__name').textContent, coloured: coloured(n), text: n.textContent, height: r.height,
            time: n.querySelector('.entry__time')?.textContent ?? '', icon: n.querySelector('.entry__icon')?.getAttribute('aria-label') ?? '',
            whole: r.top >= area.top - 0.5 && r.bottom <= area.bottom + 0.5,
            box: { top: r.top, bottom: Math.min(r.bottom, r.top + 60), left: r.left, right: r.right }, expanded: n.getAttribute('aria-expanded') === 'true',
          };
        }),
        scrolls: list.scrollHeight - list.clientHeight,
        waiting: document.querySelector('#waiting-count').textContent,
        status: coloured(document.querySelector('.col--status')),
        hub: !document.querySelector('#hub-state').hidden,
        pulls: [...document.querySelectorAll('#pulls .pull')].filter((n) => n.getClientRects().length > 0).length,
        column: coloured(document.querySelector('.col--waiting')),
      };
    })()`);
  const rowOf = (rows: Row[], n: number) => rows.find((r) => r.name === name(n))!;

  // ---------- nothing needs the person ----------
  await openDisplay(browser, startFile);
  let s = await until('the display shows the sessions, the pull request and the monitors', async () => {
    const now = await seen();
    return now.rows.length === SESSIONS && now.pulls === 1 ? now : null;
  });
  await pause(600);
  s = await seen();
  await screenshot(browser, shots, 'calm');
  check(s.rows.every((r) => r.whole) && s.scrolls <= 0, `${SESSIONS} sessions are wholly in view, nothing to scroll (${s.rows.map((r) => Math.round(r.height)).join(', ')} px)`);
  check(new Set(s.rows.map((r) => Math.round(r.height))).size === 1, 'each takes the same room');
  check(s.rows.every((r) => r.coloured.length === 0), `at work in any mode but one no session is coloured (${s.rows.flatMap((r) => r.coloured).join(', ') || 'none'})`);
  check(s.waiting === '', 'no number stands at "waiting for you", although a pull request is open');
  check(s.column.length === 0 && s.status.length === 0 && !s.hub, 'no colour in the other columns either, and no line says that the hub is connected');

  check(s.rows.every((r) => r.text === r.name && /^(Working|Arbeitet)$/.test(r.icon)), `each says its name and, with an icon, that it works (${s.rows[0]!.icon})`);

  // ---------- how long: from a minute on ----------
  ahead = 5 * 60_000;
  await send(1, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {}, ...run('auto') });
  s = await until('five minutes later the others say how long', async () => {
    const now = await seen();
    return now.rows.filter((r) => r.time !== '').length === SESSIONS - 1 ? now : null;
  });
  check(rowOf(s.rows, 1).time === '' && s.rows.filter((r) => r.time === '5 min').length === SESSIONS - 1, 'without an event for five minutes a session says so, the one just heard of does not');
  for (let n = 2; n <= SESSIONS; n++) await send(n, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {}, ...run(modes[n % modes.length]!) });
  await until('all of them reported again', async () => (await seen()).rows.every((r) => r.time === ''));

  // ---------- one comes to its end: newly done until somebody looks ----------
  const WORDS = 'All eight levels run. Shall I build the harbour next?';
  await send(5, { hook_event_name: 'Stop', last_assistant_message: `## Result\n\nThe tests are green.\n\n**All eight levels** run. Shall I build the harbour next?`, ...run('auto') });
  s = await until('the session that ended is newly done', async () => {
    const now = await seen();
    return rowOf(now.rows, 5).coloured.length === 1 ? now : null;
  });
  await screenshot(browser, shots, 'newly-done');
  check(/^(Newly done|Neu fertig)$/.test(rowOf(s.rows, 5).coloured[0]!), `a session that came to its end is newly done ("${rowOf(s.rows, 5).coloured[0]}")`);
  check(s.rows[0]!.name === name(5), 'it stands on top');
  check(rowOf(s.rows, 5).text.includes(WORDS), 'and says what it said last, without its marks and headings');
  check(s.waiting === '', 'it is not counted as waiting');
  check(s.rows.every((r) => r.whole), 'all eight are still in view');
  const plain = rowOf(s.rows, 1).height;
  const reload = async () => {
    await browser.evaluate('window.__before = true');
    await browser.send('Page.reload');
    return until('the page is loaded again', async () => {
      if (await browser.evaluate<boolean>('window.__before === true')) return null;
      const now = await seen().catch(() => null);
      return now && now.rows.length === SESSIONS ? now : null;
    });
  };
  s = await reload();
  check(rowOf(s.rows, 5).coloured.length === 1, 'loaded again, the page still says so');
  const at = rowOf(s.rows, 5).box;
  await tap(browser, (at.left + at.right) / 2, (at.top + at.bottom) / 2);
  s = await until('a tap ends it', async () => {
    const now = await seen();
    return rowOf(now.rows, 5).coloured.length === 0 ? now : null;
  });
  check(rowOf(s.rows, 5).expanded, 'a tap opens its details, and it is not new any more');
  check(rowOf((await reload()).rows, 5).coloured.length === 0, 'nor after the page was loaded again');
  // The hub writes its sessions every five seconds.
  const saved = await until('the hub has written its sessions', async () => {
    const text = fs.existsSync(sessionsFile) ? fs.readFileSync(sessionsFile, 'utf8') : '';
    return text.includes('overview-5') ? text : null;
  }, 12_000);
  check(!saved.includes('harbour') && !fs.readFileSync(path.join(dir, 'audit.jsonl'), { encoding: 'utf8', flag: 'a+' }).includes('harbour'), 'its last words are in no file of the hub');

  // ---------- one asks something in the app ----------
  await send(3, { hook_event_name: 'PostToolUse', tool_name: 'mcp__ccd_turn__wrap_up', tool_input: { ask: 'Which one first?', actions: [] } });
  await send(3, { hook_event_name: 'Stop', ...run('default') });
  await send(6, { hook_event_name: 'Stop', last_assistant_message: 'Done.', ...run('auto') });
  s = await until('the session that asks and the one newly done show', async () => {
    const now = await seen();
    return rowOf(now.rows, 3).coloured.length === 1 && rowOf(now.rows, 6).coloured.length === 1 ? now : null;
  });
  await screenshot(browser, shots, 'asks');
  check(s.rows[0]!.name === name(3) && s.rows[1]!.name === name(6), 'the one that asks stands above the one newly done');
  check(/^1\b/.test(s.waiting), `and is counted as waiting ("${s.waiting}")`);

  // ---------- one ends at an error: red with the reason until somebody looks, the app's message in its details ----------
  const MESSAGE = 'API Error: 529 The violet server is overloaded.';
  await send(4, { hook_event_name: 'StopFailure', error: 'server_error', last_assistant_message: MESSAGE, ...run('default') });
  s = await until('the session that failed shows', async () => {
    const now = await seen();
    return rowOf(now.rows, 4).coloured.length === 1 ? now : null;
  });
  await screenshot(browser, shots, 'failed');
  const reason = /^(Error: problem at the provider|Fehler: Störung beim Anbieter)$/;
  check(reason.test(rowOf(s.rows, 4).icon) && (await browser.evaluate<string>("document.querySelector('#agents .entry__icon--danger')?.getAttribute('aria-label') ?? ''")) === rowOf(s.rows, 4).icon, `a turn that ended at an error is red and says why ("${rowOf(s.rows, 4).icon}")`);
  check(s.rows.slice(0, 3).map((r) => r.name).join() === [3, 4, 6].map(name).join(), 'it stands below the one that asks and above the one newly done');
  check(rowOf(s.rows, 4).text === `${name(4)}${rowOf(s.rows, 4).icon}`, "its row has the reason in the display's words, not the app's message");
  check(/^1\b/.test(s.waiting) && (await browser.evaluate<string>("document.querySelector('#agents-count').textContent")).match(/1 (error|Fehler)/) !== null, 'it is counted as an error, not as waiting');
  await send(4, { hook_event_name: 'Notification', notification_type: 'idle_prompt' });
  await pause(400);
  check(reason.test(rowOf((await seen()).rows, 4).icon), 'idle after it, it is not done all of a sudden');
  check(rowOf((await reload()).rows, 4).coloured.length === 1, 'loaded again, the page still says so');
  const failedAt = rowOf((await seen()).rows, 4).box;
  await tap(browser, (failedAt.left + failedAt.right) / 2, (failedAt.top + failedAt.bottom) / 2);
  s = await until('a tap ends the red', async () => {
    const now = await seen();
    return rowOf(now.rows, 4).coloured.length === 0 ? now : null;
  });
  await screenshot(browser, shots, 'failed-details');
  check(rowOf(s.rows, 4).expanded && rowOf(s.rows, 4).text.includes(MESSAGE) && reason.test(rowOf(s.rows, 4).icon), "its details have the app's message, and the icon still says why, in grey");
  const known = rowOf(s.rows, 4).box;
  await tap(browser, (known.left + known.right) / 2, (known.top + known.bottom) / 2);
  await send(4, { hook_event_name: 'UserPromptSubmit', prompt: 'x', ...run('default') });
  await until('its next prompt ends it', async () => /^(Working|Arbeitet)$/.test(rowOf((await seen()).rows, 4).icon));

  // ---------- one stops at an action that its own check blocked: it waits for somebody, and says at which ----------
  const LONG_TOOL = 'mcp__a_server_with_a_long_name__create_a_new_release_and_send_everybody_a_message_about_it';
  for (const [tool, word] of [['Bash', /^(Blocked|Blockiert): Bash$/], [LONG_TOOL, /^(Blocked|Blockiert): create_a_new_release/]] as const) {
    await send(2, { hook_event_name: 'PermissionDenied', tool_name: tool, tool_input: { command: 'violet push' }, reason: '[Violet rule]', ...run('auto') });
    await send(2, { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: 'notes.md' }, ...run('auto') });
    await send(2, { hook_event_name: 'Stop', last_assistant_message: 'I was not allowed to push. Please do it yourself.', ...run('auto') });
    s = await until('the session that stopped at a blocked action waits', async () => {
      const now = await seen();
      return word.test(rowOf(now.rows, 2).icon) && /^2\b/.test(now.waiting) ? now : null;
    });
    await screenshot(browser, shots, tool === 'Bash' ? 'blocked' : 'blocked-long');
    check(s.rows.slice(0, 2).map((r) => r.name).sort().join() === [2, 3].map(name).join(), `a session that stopped at a blocked action stands on top with the one that asks ("${rowOf(s.rows, 2).icon.slice(0, 40)}")`);
    check(rowOf(s.rows, 2).text.includes('Please do it yourself.') && rowOf(s.rows, 2).whole, 'its row has its last words and is in view');
    const due = await browser.evaluate<{ text: string; label: string; inside: boolean; named: boolean } | null>(`(() => {
      const item = [...document.querySelectorAll('.answer')].find((e) => e.textContent.includes(${JSON.stringify(name(2))}));
      if (!item) return null;
      const box = item.getBoundingClientRect();
      const word = item.querySelector('.az-label');
      const title = item.querySelector('.entry__name');
      const [w, n] = [word.getBoundingClientRect(), title.getBoundingClientRect()];
      return { text: item.textContent, label: word.textContent, inside: w.left >= box.left && w.right <= box.right + 0.5 && item.scrollWidth <= item.clientWidth, named: n.width > 60 && n.height > 0 };
    })()`);
    check(due !== null && word.test(due.label.trim()), `the waiting column says it too ("${due?.label.trim().slice(0, 40)}")`);
    check(due !== null && due.inside && due.named, 'its line fits there, with the name of the session');
    check(!(await browser.evaluate<string>('document.body.textContent')).match(/violet push|Violet rule/), 'what was blocked and why is nowhere on the display');
    await send(2, { hook_event_name: 'UserPromptSubmit', prompt: 'x', ...run('auto') });
    await until('its next prompt ends it', async () => {
      const now = await seen();
      return /^(Working|Arbeitet)$/.test(rowOf(now.rows, 2).icon) && /^1\b/.test(now.waiting);
    });
  }

  // A session that skips every check: an open lock, which is no triangle, as that means a request.
  await send(7, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, ...run('bypassPermissions') });
  await send(8, { hook_event_name: 'Stop', ...run('default') });
  s = await until('one ends without a word', async () => {
    const now = await seen();
    return rowOf(now.rows, 8).coloured.length === 1 && rowOf(now.rows, 7).coloured.length === 1 ? now : null;
  });
  await screenshot(browser, shots, 'labels');
  check(s.rows.filter((r) => r.coloured.length > 0).map((r) => r.name).sort().join() === [3, 6, 7, 8].map(name).join(), 'in colour are only the one that asks, the two newly done and the one that skips every check');
  check(/^(Unchecked|Ungeprüft)$/.test(rowOf(s.rows, 7).coloured[0]!) && /^(Working|Arbeitet)$/.test(rowOf(s.rows, 7).icon), `that one has an icon for it besides its state (${rowOf(s.rows, 7).coloured[0]})`);
  const heights = [7, 8].map((n) => rowOf(s.rows, n).height);
  check(heights.every((height) => Math.abs(height - plain) < 1), `a state in colour makes no row higher (${heights.map(Math.round).join(', ')} px, ${Math.round(plain)} without)`);

  // ---------- what a row leaves out, its details say ----------
  const PROMPT = 'Play through all eight levels of the harbour build in the browser, write down what does not work, what is slow and what nobody would understand without help';
  const STEP = 'Build the list of levels, with a word for each of them that somebody who sees the harbour for the first time understands';
  const list = (input: Record<string, unknown>) => send(7, { hook_event_name: 'PostToolUse', tool_name: 'mcp__ccd_turn__update_plan', tool_input: input, session_title: PROMPT, ...run('bypassPermissions') });
  await list({ items: [{ content: 'Read the notes', status: 'in_progress' }, { content: STEP, status: 'pending' }, { content: 'Test it', status: 'pending' }] });
  await list({ advance: true });
  const prompted = () =>
    browser.evaluate<{ box: Box; text: string; cut: boolean; details: string; wide: number } | null>(`(() => {
      const n = [...document.querySelectorAll('#agents .agent')].find((n) => n.querySelector('.entry__name').textContent === ${JSON.stringify(PROMPT)});
      if (!n) return null;
      const title = n.querySelector('.entry__name');
      const r = n.getBoundingClientRect();
      return { box: { top: r.top, bottom: r.top + 60, left: r.left, right: r.right }, text: n.textContent,
        cut: title.scrollHeight > title.clientHeight + 1, details: n.querySelector('.agent__details')?.textContent ?? '',
        wide: Math.max(0, ...[...n.querySelectorAll('.agent__details dd')].map((dd) => Math.max(dd.scrollWidth - dd.clientWidth, dd.getBoundingClientRect().right - r.right))) };
    })()`);
  let p = (await until('the session named by its prompt shows', prompted))!;
  check(p.cut && p.text === PROMPT, 'a name too long for two lines is cut; the row says nothing else');
  const place = p.box;
  await tap(browser, (place.left + place.right) / 2, (place.top + place.bottom) / 2);
  p = await until('its details open', async () => {
    const now = await prompted();
    return now?.details ? now : null;
  });
  await screenshot(browser, shots, 'details');
  check(!p.cut, 'open, it shows its whole name');
  check(/(Working|Arbeitet) · /.test(p.details) && p.details.includes('overview'), 'its details say the state in words and the project');
  check(new RegExp(`(Step|Schritt)2 (of|von) 3 · ${STEP}`).test(p.details) && !/Last tool|Zuletzt/.test(p.details), 'the step it is at, in place of the last tool');
  check(p.wide <= 0.5, `all of it within the row (${Math.round(p.wide)} px over)`);
  check(/Claude · Opus 5\.6 · (high|hoch)/.test(p.details) && /unchecked|ungeprüft/.test(p.details), 'and the agent with model and effort, and the mode');
  await tap(browser, (place.left + place.right) / 2, (place.top + place.bottom) / 2);
  await send(7, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {}, ...run('bypassPermissions') });

  // ---------- names in full, sessions of the same name, a compaction ----------
  const LONG = 'Import the price list from the supplier portal';
  const twin = (n: number, body: Record<string, unknown>) => hook(hub.port, token, `twin-${n}`, { cwd: 'C:\\Projects\\shop-api', ...body });
  await send(1, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: {}, session_title: LONG, ...run('auto') });
  await send(2, { hook_event_name: 'Stop', session_title: `${LONG} again`, cwd: 'C:\\Projects\\supplier-portal-importer', ...run('bypassPermissions') });
  await twin(1, { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
  await twin(2, { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
  const request = twin(1, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  await twin(2, { hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Which list first?', options: [{ label: 'A' }, { label: 'B' }] }] } });
  const lines = () =>
    browser.evaluate<{ rows: Array<{ name: string; extra: string; state: string; gap: number; cut: string[]; height: number; percent: string }>; card: string; answer: string; cut: string[]; count: string }>(`(() => {
      const cutIn = (node, names) => names.filter((name) => {
        const n = node.querySelector(name);
        if (!n) return false;
        const r = n.getBoundingClientRect();
        return (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1) && getComputedStyle(n).display !== 'inline' || r.right > node.getBoundingClientRect().right + 0.5;
      });
      const text = (node, name) => node.querySelector(name)?.textContent ?? '';
      const card = document.querySelector('#queue .card');
      const answer = [...document.querySelectorAll('#answers .answer')].find((n) => n.querySelector('.entry__name').textContent === 'shop-api');
      return {
        rows: [...document.querySelectorAll('#agents .agent')].map((n) => {
          const behind = n.querySelector('.entry__extra')?.getBoundingClientRect().left ?? 0;
          return { gap: behind - n.querySelector('.entry__name').getBoundingClientRect().right, name: text(n, '.entry__name'), extra: text(n, '.entry__extra'), state: n.querySelector('.entry__icon').getAttribute('aria-label'),
            cut: cutIn(n, ['.entry__name', '.entry__extra', '.entry__time']), height: n.getBoundingClientRect().height, percent: text(n, '.meter__value') };
        }),
        card: card ? text(card, '.card__extra') : '',
        answer: answer ? text(answer, '.entry__extra') : '',
        cut: [...(card ? cutIn(card, ['.card__extra', '.card__wait']) : []), ...(answer ? cutIn(answer, ['.entry__extra', '.az-label']) : [])],
        count: document.querySelector('#agents-count').textContent,
      };
    })()`);
  let l = await until('the long names, the twins, their card and their question show', async () => {
    const now = await lines();
    return now.rows.length === SESSIONS + 2 && now.card !== '' && now.answer !== '' ? now : null;
  });
  await screenshot(browser, shots, 'names');
  const long = l.rows.filter((r) => r.name.startsWith(LONG));
  check(long.length === 2 && long.every((r) => r.cut.length === 0), `long names show in full (${long.map((r) => r.cut.join(' ') || 'whole').join(', ')})`);
  check(l.rows.every((r) => r.cut.length === 0 && r.state !== ''), 'nothing of any row is cut, and each says its state');
  check(l.rows.filter((r) => r.extra !== '').every((r) => r.gap >= 0 && r.gap < 30), 'what tells two of the same name apart stands right behind it');
  check(long.every((r) => r.height < plain + 30), `they take one more line at most (${long.map((r) => Math.round(r.height)).join(', ')} px, ${Math.round(plain)} for a short one)`);
  const twins = l.rows.filter((r) => r.name === 'shop-api').map((r) => r.extra);
  check(twins.length === 2 && twins[0] !== '' && twins[1] !== '' && twins[0] !== twins[1], `two sessions of the same name are told apart (${twins.join(', ')})`);
  check(l.rows.filter((r) => r.extra !== '').length === 2, 'the others have nothing behind their name');
  check(twins.includes(l.card) && twins.includes(l.answer) && l.card !== l.answer, `the card and the question say the same of them (${l.card}, ${l.answer})`);
  check(l.cut.length === 0, `nor is it cut there (${l.cut.join(', ') || 'whole'})`);

  hub.board.setContext('overview-1', { used: 900_000, size: 1_000_000 });
  await send(1, { hook_event_name: 'PreCompact', trigger: 'auto', session_title: LONG });
  const compacting = /^(Compacting|Verdichtet)$/;
  l = await until('the compaction shows', async () => {
    const now = await lines();
    return now.rows.some((r) => compacting.test(r.state)) ? now : null;
  });
  await screenshot(browser, shots, 'compacting');
  const working = l.count;
  check(l.rows.find((r) => r.name === LONG)!.percent !== '', `while it is compacted a session says so ("${l.rows.find((r) => r.name === LONG)!.state}")`);
  check(!(await seen()).rows.find((r) => r.name === LONG)!.coloured.length, 'in grey');
  await send(1, { hook_event_name: 'PostCompact', trigger: 'auto', compact_summary: 'x', session_title: LONG });
  l = await until('the compaction is over', async () => {
    const now = await lines();
    return now.rows.some((r) => compacting.test(r.state)) ? null : now;
  });
  check(l.rows.find((r) => r.name === LONG)!.percent === '', 'after it the old context is gone until the next answer');
  check(l.count === working, `and it counted as working all the while ("${l.count}")`);
  await twin(1, { hook_event_name: 'Stop' });
  await request;

  // ---------- a session of T3 Code ----------
  const inT3 = (body: Record<string, unknown>) =>
    hook(hub.port, token, 't3-1', { session_title: 'From T3 Code', ...run('default'), ...body }, { 'X-Stellwerk-App-Session': '', 'X-Stellwerk-T3-Thread': T3_THREAD });
  await inT3({ hook_event_name: 'UserPromptSubmit', prompt: 'x' });
  /** An element inside `root`, scrolled into view: where it is and what it says. */
  const part = (root: string, selector: string) =>
    browser.call<{ box: Box; text: string } | null>(
      `(root, selector) => {
        const n = [...document.querySelectorAll(root)].find((x) => x.textContent.includes('From T3 Code'))?.querySelector(selector);
        if (!n) return null;
        n.scrollIntoView({ block: 'nearest' });
        const r = n.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { box: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, text: n.textContent } : null;
      }`,
      root,
      selector,
    );
  const tapOn = (box: Box) => tap(browser, (box.left + box.right) / 2, (box.top + box.bottom) / 2);
  await until('the session of T3 Code is there', () => part('#agents .agent', '.entry__name'));
  await pause(600);
  await tapOn((await part('#agents .agent', '.entry__name'))!.box);
  const t3Open = await until('its details show the button', () => part('#agents .agent', '.agent__open'));
  check(/^(Open in T3 Code|In T3 Code öffnen)$/.test(t3Open.text), `its details end with "${t3Open.text}"`);
  const t3Details = await browser.evaluate<string>(`[...document.querySelectorAll('#agents .agent')].find((n) => n.textContent.includes('From T3 Code')).innerText`);
  check(t3Details.includes('Claude · T3 Code · Opus 5.6'), 'and name the agent and where it runs');
  await screenshot(browser, shots, 't3-code');
  await tapOn((await part('#agents .agent', '.agent__open'))!.box);
  await until('the hub opens it', async () => opened.length === 1);
  check(opened[0] === `t3code://threads/${T3_ENVIRONMENT}/${T3_THREAD}`, `a tap on it opens the thread in T3 Code (${opened[0]})`);
  const t3Said = await until('the display says where', () => browser.evaluate<string | null>(`(() => { const t = document.querySelector('#toast'); return t.hidden ? null : t.textContent; })()`));
  check(/T3 Code …$/.test(t3Said), `and the display says so ("${t3Said}")`);
  const t3Request = inT3({ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  const t3Third = await until('its card shows', () => part('#waiting-list .card', '.card__actions button:last-child'));
  check(t3Third.text === 'In T3 Code', `the third button of its card says "${t3Third.text}"`);
  await screenshot(browser, shots, 't3-code-card');
  await inT3({ hook_event_name: 'Stop' });
  await t3Request;

  // ---------- a session of Cursor ----------
  const LAST = 'Both files are written and the tests pass.';
  const ofCursor = (name: string, more: Record<string, unknown> = {}) =>
    hook(hub.port, token, 'cursor-1', { hook_event_name: name, folder: '/c:/Projects/harbour-in-cursor', model: 'grok-4.7', ...more }, {}, CURSOR_HOOK_PATH);
  const cursorRow = () =>
    browser.evaluate<{ box: Box; icon: string; text: string; details: string; opens: number } | null>(`(() => {
      const n = [...document.querySelectorAll('#agents .agent')].find((n) => n.querySelector('.entry__name').textContent === 'harbour-in-cursor');
      if (!n) return null;
      n.scrollIntoView({ block: 'nearest' });
      const r = n.querySelector('.entry__name').getBoundingClientRect();
      return { box: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, icon: n.querySelector('.entry__icon')?.getAttribute('aria-label') ?? '',
        text: n.textContent, details: n.querySelector('.agent__details')?.innerText ?? '', opens: n.querySelectorAll('.agent__open').length };
    })()`);
  await ofCursor('beforeSubmitPrompt');
  await until('the session of Cursor is there', cursorRow);
  await pause(600);
  await tapOn((await cursorRow())!.box);
  const cursorOpen = (await until('its details are open', async () => {
    const row = await cursorRow();
    return row && row.details !== '' ? row : null;
  }))!;
  await screenshot(browser, shots, 'cursor');
  check(cursorOpen.details.includes('Cursor · grok-4.7'), `its details name Cursor and the model (${JSON.stringify(cursorOpen.details)})`);
  check(/does not say when it waits for you|auf dich wartet, sieht Stellwerk nicht/.test(cursorOpen.details), 'and say that the display cannot tell whether it waits');
  check(cursorOpen.opens === 0, 'there is nothing to open');
  await ofCursor('afterAgentResponse', { text: LAST });
  await ofCursor('stop', { status: 'completed' });
  const cursorDone = (await until('it is done with its last words', async () => {
    const row = await cursorRow();
    return row?.text.includes(LAST) ? row : null;
  }))!;
  check(/^(Newly done|Done|Neu fertig|Fertig)/.test(cursorDone.icon), `and its icon says so ("${cursorDone.icon}")`);
  await screenshot(browser, shots, 'cursor-done');
} finally {
  await edge?.close();
  await hub.close();
  await pause(500);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('Overview check passed.');
