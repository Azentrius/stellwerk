// The display at a glance in a real Edge at 1920×720: while nothing needs the person, nothing is coloured and no
// number stands at "waiting for you"; eight sessions show without scrolling, each in two lines, with its last
// words; a session that comes to its end is newly done, on top, and says what it said last, also after the page
// was loaded again, until somebody taps it; one that asks something in the app stands above it and is counted;
// one that stops asking for permission is the only mode in colour. An isolated hub with a made-up token; the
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
const hub = await startHub({
  // The checks open nothing on this machine.
  open: () => {},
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
    height: number;
    whole: boolean;
    box: Box;
    expanded: boolean;
  }
  const seen = () =>
    browser.evaluate<{ rows: Row[]; scrolls: number; waiting: string; status: string[]; hub: boolean; pulls: number; column: string[] }>(`(() => {
      const list = document.querySelector('#agents');
      const area = list.getBoundingClientRect();
      // Labels in a colour other than the neutral one, by their words.
      const coloured = (node) => [...node.querySelectorAll('.az-label')].filter((n) => /az-label--(info|success|warning|danger)/.test(n.className)).map((n) => n.textContent);
      return {
        rows: [...list.querySelectorAll('.agent')].map((n) => {
          const r = n.getBoundingClientRect();
          return {
            name: n.querySelector('.entry__name').textContent, coloured: coloured(n), text: n.textContent, height: r.height,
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

  // ---------- one comes to its end: newly done until somebody looks ----------
  const WORDS = 'All eight levels run. Shall I build the harbour next?';
  await send(5, { hook_event_name: 'Stop', last_assistant_message: `## Result\n\nThe tests are green.\n\n**All eight levels** run. Shall I build the harbour next?`, ...run('auto') });
  s = await until('the session that ended is newly done', async () => {
    const now = await seen();
    return rowOf(now.rows, 5).coloured.length === 1 ? now : null;
  });
  await screenshot(browser, shots, 'newly-done');
  check(/^(Newly done|Neu fertig) · /.test(rowOf(s.rows, 5).coloured[0]!), `a session that came to its end is newly done ("${rowOf(s.rows, 5).coloured[0]}")`);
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

  // ---------- one that no longer asks for permission ----------
  await send(7, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, ...run('bypassPermissions') });
  s = await until('the mode without permission requests shows', async () => {
    const now = await seen();
    return rowOf(now.rows, 7).coloured.length === 1 ? now : null;
  });
  check(s.rows.filter((r) => r.coloured.length > 0).length === 3, `a session that never asks says so in colour ("${rowOf(s.rows, 7).coloured[0]}")`);

  // A label makes no row higher: with a last word the row has a third line, without one it stays as it was.
  await send(8, { hook_event_name: 'Stop', ...run('default') });
  s = await until('one ends without a word', async () => {
    const now = await seen();
    return rowOf(now.rows, 8).coloured.length === 1 ? now : null;
  });
  await screenshot(browser, shots, 'labels');
  const heights = [7, 8].map((n) => rowOf(s.rows, n).height);
  check(heights.every((height) => Math.abs(height - plain) < 1), `a label makes no row higher (${heights.map(Math.round).join(', ')} px, ${Math.round(plain)} without)`);
} finally {
  await edge?.close();
  await hub.close();
  await pause(500);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('Overview check passed.');
