// Starts a hub with made-up sessions and open requests: for screenshots and for working on the display
// without the real token or audit log (a fresh token, the audit log in a temporary folder).
//
// Usage: npm run build && node tools/demo.ts [port] [--more] [--question]     then open http://127.0.0.1:4781/?lang=en
//
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { CODEX_HOOK_PATH, HOOK_PATH, QUESTION_HOOK_PATH } from '../src/config.ts';
import { hookToken, startHub } from '../src/hub/hub.ts';

const ROOT = path.join(import.meta.dirname, '..');
const port = Number(process.argv.slice(2).find((arg) => /^\d+$/.test(arg)) ?? 4781);
const token = randomBytes(32).toString('hex');
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
// A stand-in for api.github.com: the demo goes to no network, to no LibreHardwareMonitor and to no Uptime
// Kuma.
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const fakeGitHub: Record<string, unknown> = {
  '/orgs/example/repos': [{ name: 'shop-api' }, { name: 'customer-portal-frontend' }],
  // Stellwerk's newest release is the one running: no note on the display.
  '/repos/Azentrius/stellwerk/releases/latest': { tag_name: `v${version}` },
  '/repos/example/shop-api/pulls': [
    { number: 41, title: 'Release 2.3', updated_at: hoursAgo(0.2), user: { login: 'dev' }, head: { sha: 'a'.repeat(40) } },
    { number: 39, title: 'Bump zod from 4.1 to 4.2', updated_at: hoursAgo(5), user: { login: 'dependabot[bot]' }, head: { sha: 'b'.repeat(40) } },
    { number: 38, title: 'Bump ws from 8.18 to 8.19', updated_at: hoursAgo(6), user: { login: 'dependabot[bot]' }, head: { sha: 'd'.repeat(40) } },
  ],
  '/repos/example/customer-portal-frontend/pulls': [
    { number: 12, title: 'New landing page', draft: true, updated_at: hoursAgo(1), user: { login: 'dev' }, head: { sha: 'c'.repeat(40) } },
  ],
  '/issues': [
    { number: 57, title: 'Retry webhooks after a timeout', updated_at: hoursAgo(3), repository: { name: 'shop-api', owner: { login: 'example' } } },
    { number: 21, title: 'Cookie banner covers the footer on small screens', updated_at: hoursAgo(26), repository: { name: 'customer-portal-frontend', owner: { login: 'example' } } },
  ],
};
const runsFor: Record<string, unknown> = {
  ['a'.repeat(40)]: [{ status: 'in_progress', conclusion: null }],
  ['b'.repeat(40)]: [{ status: 'completed', conclusion: 'success' }],
  ['c'.repeat(40)]: [{ status: 'completed', conclusion: 'failure' }],
  ['d'.repeat(40)]: [{ status: 'completed', conclusion: 'success' }],
};
/** Pull requests with a conflict with their base; the others can be merged. */
const conflicts = new Set(['/repos/example/shop-api/pulls/41']);
const demoFetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input));
  const body = url.pathname.endsWith('/actions/runs')
    ? { workflow_runs: runsFor[url.searchParams.get('head_sha') ?? ''] ?? [] }
    : /\/pulls\/\d+$/.test(url.pathname)
      ? { mergeable: !conflicts.has(url.pathname) }
      : fakeGitHub[url.pathname];
  return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
}) as typeof fetch;
// And one for LibreHardwareMonitor on 127.0.0.1:8085, with values that move a little.
const sensor = (id: string, name: string, type: string, value: string) => ({ Text: name, SensorId: id, Type: type, RawValue: value, Children: [] });
const wobble = (base: number) => (base + Math.random() * 4 - 2).toFixed(1);
const demoHardwareFetch = (async () =>
  new Response(
    JSON.stringify({
      Text: 'Sensor',
      Children: [
        {
          Text: 'DEMO-PC',
          Children: [
            sensor('/intelcpu/0/load/0', 'CPU Total', 'Load', `${wobble(23)} %`),
            sensor('/intelcpu/0/temperature/13', 'CPU Package', 'Temperature', `${wobble(61)} °C`),
            sensor('/gpu-nvidia/0/load/0', 'GPU Core', 'Load', `${wobble(8)} %`),
            sensor('/gpu-nvidia/0/temperature/0', 'GPU Core', 'Temperature', `${wobble(48)} °C`),
            sensor('/ram/load/0', 'Memory', 'Load', '45.2 %'),
            sensor('/ram/data/0', 'Memory Used', 'Data', '14.3 GB'),
            sensor('/ram/data/1', 'Memory Available', 'Data', '17.4 GB'),
          ],
        },
      ],
    }),
    { status: 200 },
  )) as typeof fetch;
// And one for Uptime Kuma's /metrics: everything up at first, then a server down and a site retrying.
const KUMA_MONITORS = [
  ...['Server - web-1', 'Server - web-2', 'Server - build', 'Server - vpn'].map((name) => ({ name, type: 'ping' })),
  ...['web-1', 'web-2', 'build', 'vpn'].map((host) => ({ name: `Backup - ${host}`, type: 'push' })),
  ...['Shop', 'Shop API', 'Customer portal', 'Status page', 'Docs', 'Analytics', 'Forms', 'Mail', 'Calendar', 'Files', 'Chat', 'Wiki']
    .map((name) => ({ name, type: 'http' })),
  { name: 'Payments sandbox', type: 'http' },
];
let kumaRounds = 0;
const demoKumaFetch = (async () => {
  const round = kumaRounds++;
  const status = (name: string) =>
    round === 0 ? 1 : name === 'Server - build' ? 0 : name === 'Customer portal' ? 2 : name === 'Payments sandbox' ? 3 : 1;
  const lines = KUMA_MONITORS.map(
    (m, i) =>
      `monitor_status{monitor_id="${i + 1}",monitor_name="${m.name}",monitor_type="${m.type}",monitor_url="https://",monitor_hostname="null",monitor_port="null"} ${status(m.name)}`,
  );
  return new Response(`# HELP monitor_status Monitor Status (1 = UP, 0= DOWN, 2= PENDING, 3= MAINTENANCE)\n# TYPE monitor_status gauge\n${lines.join('\n')}\n`, {
    status: 200,
  });
}) as typeof fetch;
// And two calendars and a task list, as their links would give them: times here and now.
const at = (days: number, hours: number, minutes = 0) => {
  const d = new Date();
  const local = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hours, minutes);
  return local.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};
/** A date here, as iCalendar writes it (noon here is the same date in UTC). */
const date = (days: number) => at(days, 12).slice(0, 8);
const ics = (...items: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...items.flat(), 'END:VCALENDAR', ''].join('\r\n');
const meeting = (title: string, start: string, end: string) => ['BEGIN:VEVENT', `SUMMARY:${title}`, `DTSTART:${start}`, `DTEND:${end}`, 'END:VEVENT'];
const nowHour = new Date().getHours();
const fakeCalendars: Record<string, string> = {
  'https://calendar.example/work.ics': ics(
    meeting('Standup', at(0, 9), at(0, 9, 15)),
    meeting('Review: payment provider', at(0, nowHour, 0), at(0, nowHour + 1, 0)),
    meeting('Release planning 2.4', at(0, nowHour + 1, 30), at(0, nowHour + 2, 30)),
    ['BEGIN:VEVENT', 'SUMMARY:Standup', `DTSTART:${at(1, 9)}`, `DTEND:${at(1, 9, 15)}`, 'RRULE:FREQ=DAILY;COUNT=5', 'END:VEVENT'],
    meeting('Customer workshop', at(2, 13), at(2, 16)),
    ['BEGIN:VEVENT', 'SUMMARY:Trade fair', `DTSTART;VALUE=DATE:${date(3)}`, `DTEND;VALUE=DATE:${date(5)}`, 'END:VEVENT'],
  ),
  'https://calendar.example/home.ics': ics(
    meeting('Dentist', at(1, 16, 30), at(1, 17, 15)),
    ['BEGIN:VEVENT', 'SUMMARY:Birthday Anna', `DTSTART;VALUE=DATE:${date(4)}`, `DTEND;VALUE=DATE:${date(5)}`, 'END:VEVENT'],
  ),
  'https://cloud.example/tasks/?export': ics(
    ['BEGIN:VTODO', 'SUMMARY:Send the invoice for October', `DUE;VALUE=DATE:${date(-2)}`, 'PRIORITY:1', 'END:VTODO'],
    ['BEGIN:VTODO', 'SUMMARY:Renew the certificate of the mail server', `DUE;VALUE=DATE:${date(0)}`, 'END:VTODO'],
    ['BEGIN:VTODO', 'SUMMARY:Book the train to the workshop', `DUE;VALUE=DATE:${date(1)}`, 'END:VTODO'],
    ['BEGIN:VTODO', 'SUMMARY:Order a new desk lamp', 'END:VTODO'],
  ),
};
const demoCalendarFetch = (async (input: string | URL | Request) => {
  const body = fakeCalendars[String(input)];
  return new Response(body ?? '', { status: body ? 200 : 404 });
}) as typeof fetch;
const demoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellwerk-demo-'));
// Made-up transcripts with nothing but the token counts of one answer, for the context rings.
const transcripts = path.join(demoDir, 'projects');
fs.mkdirSync(path.join(transcripts, 'demo'), { recursive: true });
const CONTEXT_TOKENS: Record<string, number> = {
  shop: 591_500,
  infra: 142_000,
  design: 860_000,
  website: 330_000,
  prices: 212_000,
  pipeline: 470_000,
  docs: 95_000,
};
for (const [session, tokens] of Object.entries(CONTEXT_TOKENS)) {
  const line = { type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 2, cache_read_input_tokens: tokens - 1_002, output_tokens: 1_000 } } };
  fs.writeFileSync(path.join(transcripts, 'demo', `${session}.jsonl`), `${JSON.stringify(line)}\n`);
}
// And one Codex session, whose rollout has a token_count with its window and the plan's limits.
const codexSessions = path.join(demoDir, 'codex', 'sessions');
fs.mkdirSync(path.join(codexSessions, '2026'), { recursive: true });
const codexRollout = path.join(codexSessions, '2026', 'rollout-demo.jsonl');
const inSeconds = (h: number) => Math.round(Date.now() / 1000 + h * 3600);
fs.writeFileSync(
  codexRollout,
  `${JSON.stringify({ type: 'turn_context', payload: { approval_policy: 'on-request', approvals_reviewer: 'user' } })}\n` +
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      type: 'event_msg',
      payload: {
        type: 'token_count',
        info: { last_token_usage: { total_tokens: 182_031 }, model_context_window: 258_400 },
        rate_limits: { primary: { used_percent: 84, window_minutes: 10_080, resets_at: inSeconds(100) }, secondary: null },
      },
    })}\n`,
);

// Codex names its threads in its session index, and the Codex app files them under its projects; the
// demo's Codex session has both.
const codexIndex = path.join(demoDir, 'codex', 'session_index.jsonl');
fs.writeFileSync(
  codexIndex,
  `${JSON.stringify({ id: 'firmware', thread_name: 'CAN driver update', updated_at: new Date().toISOString() })}\n` +
    `${JSON.stringify({ id: 'webhooks', thread_name: 'Retry failed webhooks', updated_at: new Date().toISOString() })}\n`,
);
// A session of Codex' command line: its transcript's first line names it so ("Codex CLI" on the display).
const codexCliRollout = path.join(codexSessions, '2026', 'rollout-cli.jsonl');
fs.writeFileSync(
  codexCliRollout,
  `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: 'webhooks', originator: 'codex-tui' } })}\n` +
    `${JSON.stringify({ type: 'turn_context', payload: { approval_policy: 'on-request', approvals_reviewer: 'user' } })}\n` +
    `${JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: 41_000 }, model_context_window: 258_400 } } })}\n`,
);
// Sessions of the last run: one unknown since a short while, three at rest behind their line.
const sessionsFile = path.join(demoDir, 'sessions.json');
const lastRun = (id: string, title: string, project: string, minutesAgo: number) => ({
  id,
  provider: 'claude',
  cwd: `C:\\Projects\\${project}`,
  title,
  project: null,
  context: null,
  lastActivity: Date.now() - minutesAgo * 60_000,
});
fs.writeFileSync(
  sessionsFile,
  JSON.stringify([
    lastRun('billing', 'Invoice export', 'billing', 6),
    lastRun('spike', 'Search spike', 'search', 120),
    lastRun('onboarding', 'Onboarding docs', 'docs', 180),
    lastRun('cleanup', 'Remove old flags', 'shop-api', 240),
  ]),
);
// Decisions of the last run in the audit log: the waiting column folds them into one line at its foot.
const decided = (minutesAgo: number, tool: string, input: Record<string, unknown>, result: string, title: string, project: string) =>
  JSON.stringify({ ts: new Date(Date.now() - minutesAgo * 60_000).toISOString(), request: `earlier-${minutesAgo}`, project, title, provider: 'claude', tool, input, result });
fs.writeFileSync(
  path.join(demoDir, 'audit.jsonl'),
  [
    decided(95, 'Bash', { command: 'npm run migrate -- --env staging' }, 'allowed', 'Invoice export', 'billing'),
    decided(70, 'Edit', { file_path: 'C:\\Projects\\shop-api\\src\\flags.ts' }, 'allowed', 'Remove old flags', 'shop-api'),
    decided(52, 'Bash', { command: 'git push --force origin main' }, 'denied', 'Remove old flags', 'shop-api'),
    decided(31, 'WebFetch', { url: 'https://example.com/api/changelog' }, 'decided-in-app', 'Search spike', 'search'),
    decided(18, 'Bash', { command: 'npm test' }, 'allowed', 'Invoice export', 'billing'),
    decided(9, 'PowerShell', { command: 'Remove-Item build -Recurse' }, 'timed-out', 'Onboarding docs', 'docs'),
  ].join('\n') + '\n',
);
const codexStateFile = path.join(demoDir, 'codex', '.codex-global-state.json');
fs.writeFileSync(
  codexStateFile,
  JSON.stringify({
    'local-projects': { p1: { name: 'Car firmware', rootPaths: ['C:\\Projects\\car-firmware'] } },
    'thread-project-assignments': { firmware: { projectKind: 'local', projectId: 'p1' } },
  }),
);

const hub = await startHub({
  port,
  token,
  holdMs: 30 * 60_000,
  scale: 1,
  version,
  sound: false,
  auditFile: path.join(demoDir, 'audit.jsonl'),
  uiRoot: path.join(ROOT, 'ui'),
  webRoot: path.join(ROOT, 'dist', 'ui'),
  github: { owner: 'example', token: `github_pat_${'demo'.repeat(8)}`, intervalMs: 3_600_000, issues: true, fetch: demoFetch },
  calendar: {
    sources: [
      { name: 'Work', url: 'https://calendar.example/work.ics' },
      { name: 'Home', url: 'https://calendar.example/home.ics' },
      { name: 'Tasks', url: 'https://cloud.example/tasks/?export', user: 'demo', password: 'demo' },
    ],
    intervalMs: 3_600_000,
    fetch: demoCalendarFetch,
  },
  hardware: { settingsFile: path.join(demoDir, 'LibreHardwareMonitor.config'), intervalMs: 5000, fetch: demoHardwareFetch },
  uptimeKuma: { url: 'http://192.0.2.10:3001', key: `uk1_${'demo'.repeat(10)}`, intervalMs: 2000, fetch: demoKumaFetch },
  context: { root: transcripts, codexRoot: codexSessions, codexIndex, intervalMs: 300 },
  codexStateFile,
  sessionsFile,
  // Made-up data with a token of its own: the demo's display needs no sign-in.
  openDisplay: true,
  // Its sessions and pull requests are made up: a tap opens nothing, it is only told.
  open: (link) => console.log(`The display would open ${link}; the demo opens nothing.`),
});
console.log(`Demo hub on http://127.0.0.1:${hub.port}/  (add ?lang=en or ?lang=de)`);
if (hub.missingBuild) console.log('The display is not built yet. Run "npm run build" first.');

function send(
  session: string,
  project: string,
  body: Record<string, unknown>,
  codex = false,
  rollout = codexRollout,
  pathname = codex ? CODEX_HOOK_PATH : HOOK_PATH,
  onReply: (reply: string) => void = () => {},
): void {
  const transcript = codex
    ? { transcript_path: rollout }
    : session in CONTEXT_TOKENS
      ? { transcript_path: path.join(transcripts, 'demo', `${session}.jsonl`) }
      : {};
  const payload = JSON.stringify({ session_id: session, cwd: `C:\\Projects\\${project}`, ...transcript, ...body });
  const req = http.request({
    host: '127.0.0.1',
    port: hub.port,
    method: 'POST',
    path: pathname,
    agent: false,
    headers: {
      Authorization: `Bearer ${hookToken(token)}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
      // Claude sessions as the desktop app's hooks send them, with the app's id of the session.
      ...(codex ? {} : { 'X-Stellwerk-App-Session': `local_demo-${session}` }),
    },
  });
  req.on('response', (res) => {
    let text = '';
    res.on('data', (chunk) => (text += String(chunk)));
    res.on('end', () => onReply(text));
  });
  req.on('error', () => {});
  req.end(payload);
}

/** A question as Claude Code sends it: to both hooks, and once answered here, the tool runs with the answers. */
function ask(session: string, project: string, body: Record<string, unknown>): void {
  const request = { hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', ...body };
  send(session, project, request);
  send(session, project, request, false, codexRollout, QUESTION_HOOK_PATH, (reply) => {
    if (!reply) return;
    const { updatedInput } = (JSON.parse(reply) as { hookSpecificOutput: { decision: { updatedInput: Record<string, unknown> } } }).hookSpecificOutput.decision;
    send(session, project, { hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: updatedInput });
  });
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// What a session runs with, as Claude Code's events carry it.
const run = (model: string, level: string, mode: string) => ({ model, effort: { level }, permission_mode: mode, context_window: { context_window_size: 1_000_000 } });
send('docs', 'docs', {
  hook_event_name: 'Stop',
  session_title: 'Update the install guide',
  ...run('claude-sonnet-5-6', 'medium', 'acceptEdits'),
  background_tasks: [{ id: 'b1', type: 'shell', status: 'running' }],
});
send('search', 'search-index', { hook_event_name: 'UserPromptSubmit', session_title: 'Faster suggestions' });
send('search', 'search-index', { hook_event_name: 'Interrupt', source: 'user', reason: 'stop', ...run('claude-opus-5-6', 'high', 'default') });
send('mobile', 'mobile-app', { hook_event_name: 'UserPromptSubmit', session_title: 'Offline mode' });
send('mobile', 'mobile-app', { hook_event_name: 'SessionEnd', reason: 'other' });
send('pipeline', 'data-pipeline', { hook_event_name: 'UserPromptSubmit', session_title: 'Nightly import: go on after a broken file' });
send('pipeline', 'data-pipeline', { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'Explore' });
send('pipeline', 'data-pipeline', { hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'Plan' });
send('firmware', 'car-firmware', { hook_event_name: 'UserPromptSubmit', model: 'gpt-6-astra', prompt: 'Update the CAN driver' }, true);
send('webhooks', 'payments', { hook_event_name: 'UserPromptSubmit', model: 'gpt-6-astra', prompt: 'Retry failed webhooks' }, true, codexCliRollout);
// A session asks the desktop app how much of the plan is used; the hook carries the answer.
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
send('pipeline', 'data-pipeline', {
  hook_event_name: 'PostToolUse',
  tool_name: 'mcp__ccd_session_mgmt__get_usage',
  tool_input: {},
  ...run('claude-opus-5-6', 'xhigh', 'auto'),
  tool_response: [
    {
      type: 'text',
      text: JSON.stringify({
        plan: {
          status: 'ok',
          windows: [
            { label: '5-hour limit', percentUsed: 28, resetsAt: inHours(1.4) },
            { label: 'Weekly · all models', percentUsed: 57, resetsAt: inHours(69) },
            { label: 'Weekly · Fable', percentUsed: 16, resetsAt: inHours(69) },
          ],
        },
      }),
    },
  ],
});
// The app's list of steps: a tap on the session shows the one it is at.
const steps = ['Find where the import stops', 'Skip a broken file and note it', 'Test with last night\'s files', 'Update the docs'];
const list = (input: Record<string, unknown>) => send('pipeline', 'data-pipeline', { hook_event_name: 'PostToolUse', tool_name: 'mcp__ccd_turn__update_plan', tool_input: input });
list({ items: steps.map((content, i) => ({ content, status: i === 0 ? 'in_progress' : 'pending' })) });
await pause(100);
list({ advance: true });
// Waiting for an answer in the app: a question, and a permission the app shows itself.
send('design', 'design-tokens', {
  hook_event_name: 'PermissionRequest',
  session_title: 'Dark theme contrast',
  tool_name: 'AskUserQuestion',
  tool_input: { questions: [{ question: 'Which contrast level?', options: [{ label: 'AA' }, { label: 'AAA' }] }] },
  ...run('claude-opus-5-6', 'high', 'plan'),
});
await pause(400);
send('infra', 'infrastructure', { hook_event_name: 'UserPromptSubmit', session_title: 'Renew certificates' });
send('infra', 'infrastructure', { hook_event_name: 'Notification', notification_type: 'permission_prompt' });
await pause(300);
send('shop', 'shop-api', {
  hook_event_name: 'PermissionRequest',
  session_title: 'Release 2.3',
  tool_name: 'Bash',
  tool_input: { command: 'git push origin release/2.3', description: 'Push the release branch' },
});
// A session that comes to its end 15 s from now and once a minute after that: newly done, with its last words.
void (async () => {
  const prices = { session_title: 'Import the price list from the supplier portal', ...run('claude-opus-5-6', 'high', 'auto') };
  for (;;) {
    send('prices', 'shop-api', { hook_event_name: 'UserPromptSubmit', ...prices });
    await pause(15_000);
    send('prices', 'shop-api', {
      hook_event_name: 'Stop',
      ...prices,
      last_assistant_message: 'All 1,204 prices are **imported**. Three articles have no price in the list: shall I leave them out of the shop?',
    });
    await pause(45_000);
  }
})();
// One whose turn ends at an error 40 s from now, and that goes on a minute and a half later.
void (async () => {
  const mail = { session_title: 'Newsletter in two languages', ...run('claude-opus-5-6', 'high', 'default') };
  for (;;) {
    send('mail', 'newsletter', { hook_event_name: 'UserPromptSubmit', ...mail });
    await pause(40_000);
    send('mail', 'newsletter', { hook_event_name: 'StopFailure', ...mail, error: 'server_error', last_assistant_message: 'API Error: 529 Overloaded. Try again in a few minutes.' });
    await pause(90_000);
  }
})();
// One whose context is compacted for 40 s out of every 90.
void (async () => {
  for (;;) {
    send('pipeline', 'data-pipeline', { hook_event_name: 'PreCompact', trigger: 'auto' });
    await pause(40_000);
    send('pipeline', 'data-pipeline', { hook_event_name: 'PostCompact', trigger: 'auto' });
    await pause(50_000);
  }
})();
// Two questions to answer on the display only with "--question": they take the column's height.
if (process.argv.includes('--question')) {
  await pause(300);
  ask('import', 'data-pipeline', {
    session_title: 'Import of the price lists',
    tool_input: {
      questions: [
        {
          question: 'What should happen to rows without a price?',
          header: 'Rows',
          multiSelect: false,
          options: [
            { label: 'Skip them', description: 'The import goes on; the log names each row' },
            { label: 'Stop the import', description: 'Nothing is imported until the list is corrected' },
          ],
        },
        {
          question: 'Who gets the report?',
          header: 'Report',
          multiSelect: true,
          options: [
            { label: 'Purchasing', description: 'By mail, every morning' },
            { label: 'Shop team', description: 'In the team channel' },
          ],
        },
      ],
    },
    ...run('claude-opus-5-6', 'high', 'auto'),
  });
}
// A second card (an edit) only with "--more"; with it the answers below no longer fit on 720 px.
if (process.argv.includes('--more')) {
  await pause(1200);
  send('checkout', 'shop-api', {
    hook_event_name: 'PermissionRequest',
    session_title: 'Rate limit for the checkout',
    tool_name: 'Edit',
    tool_input: {
      file_path: 'C:\\Projects\\shop-api\\src\\checkout\\limits.ts',
      old_string: 'const limit = 100;',
      new_string: 'const limit = 10; // per minute and address\nconst window = 60_000;',
    },
  });
}
