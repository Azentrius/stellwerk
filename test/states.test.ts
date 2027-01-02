// The display's states in the design system's language: each kind with its fixed icon, always with a word.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChecksState, Failure, SessionStatus, SessionView } from '../src/shared/protocol.js';
import { pickTexts } from '../ui/src/i18n.ts';
import { ago, clock, elapsed } from '../ui/src/time.ts';
import { ICONS } from '../ui/src/icons.ts';
import { appName, modelName, naming, providerName, tellApart } from '../ui/src/naming.ts';
import { checksState, compacts, failingFor, hubState, modeState, monitorState, sessionState, state, type State } from '../ui/src/states.ts';

const languages = ['en', 'de'].map((lang) => pickTexts([lang]).texts);
const en = languages[0]!;
const STATUSES: SessionStatus[] = ['permission', 'waiting', 'working', 'done', 'unknown', 'ended'];
const session = (status: SessionStatus, extra: Partial<SessionView> = {}) => ({ status, waitingFor: status === 'waiting' ? ('question' as const) : null, denied: null, stopped: null, failed: null, background: 0, ...extra });
const CHECKS: ChecksState[] = ['passing', 'failing', 'pending', 'none'];

const FAILURES: Failure[] = ['limit', 'provider', 'sign-in', 'billing', 'model', 'too-long', 'other'];

const FIXED_ICON = {
  success: 'check-circle',
  info: 'info-circle',
  warning: 'exclamation-triangle',
  danger: 'exclamation-circle',
} as const;

function assertSpoken(s: State): void {
  assert.ok(s.text.trim().length > 0, 'every state has a word');
  assert.equal(s.text[0], s.text[0]!.toUpperCase(), `a label starts with a capital: ${s.text}`);
  if (s.tone === 'neutral') {
    assert.ok(!(Object.values(FIXED_ICON) as (string | null)[]).includes(s.icon), `a neutral state has no icon that means a judgement: ${s.icon}`);
  } else {
    assert.equal(s.icon, FIXED_ICON[s.tone], `${s.tone} has its fixed icon`);
  }
  if (s.icon) assert.ok(s.icon in ICONS);
}

test('sessions: a finished turn says when it was stopped or left something running, without judgement', () => {
  for (const texts of languages) {
    const stopped = sessionState(session('done', { stopped: 'user' }), false, texts);
    const running = sessionState(session('done', { background: 2 }), false, texts);
    assert.deepEqual([stopped.tone, running.tone], ['neutral', 'neutral']);
    assert.equal(new Set([stopped.text, running.text, sessionState(session('done'), false, texts).text]).size, 3);
    // While it waits, how the turn before ended says nothing.
    assert.equal(sessionState(session('waiting', { background: 1 }), false, texts).text, texts.waitingFor.question);
  }
});

test('sessions: a row has no word for its state, so each state has an icon, and those without a colour one of their own', () => {
  const quiet = [
    sessionState(session('working'), false, en),
    sessionState(session('done'), false, en),
    sessionState(session('done', { stopped: 'user' }), false, en),
    sessionState(session('done', { background: 1 }), false, en),
    sessionState(session('unknown'), false, en),
    sessionState(session('ended'), false, en),
    sessionState(session('done', { failed: 'other' }), false, en),
  ];
  assert.deepEqual(quiet.map((s) => s.icon), ['pending', 'check', 'stop', 'clock', 'history', 'stop-circle', 'ban']);
  for (const status of STATUSES) assert.notEqual(sessionState(session(status), false, en).icon, null);
});

test('sessions: a turn that ended at an error is red until somebody looked, says why in both languages, and gives way to a request', () => {
  for (const texts of languages) {
    for (const failed of FAILURES) {
      const [fresh, known] = [true, false].map((isNew) => sessionState(session('done', { failed }), isNew, texts));
      assert.deepEqual([fresh!.tone, known!.tone, fresh!.text], ['danger', 'neutral', known!.text]);
      assertSpoken(fresh!);
      assertSpoken(known!);
    }
    assert.equal(new Set(Object.values(texts.failures)).size, FAILURES.length);
  }
  assert.equal(sessionState(session('permission', { failed: 'limit' }), false, en).tone, 'warning');
});

test('modes: only the one that runs everything unchecked needs attention', () => {
  const tones = (['default', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions', 'auto_review'] as const).map((mode) => modeState(mode, en)?.tone);
  assert.deepEqual(tones, [undefined, undefined, undefined, undefined, undefined, 'warning', undefined]);
  assert.equal(modeState(null, en), null);
  // The triangle in a row means a request that waits.
  assert.deepEqual(modeState('bypassPermissions', en), { tone: 'warning', icon: 'lock-open', text: 'Unchecked' });
});

test('models read as people say them; names of another form stay as they are', () => {
  assert.deepEqual(
    ['claude-opus-5-6', 'claude-haiku-5-5', 'claude-fable-5', 'claude-sonnet-4-5-20250929', 'claude-opus-5-5[1m]', 'gpt-6-astra', 'claude-3-5-sonnet'].map(modelName),
    ['Opus 5.6', 'Haiku 5.5', 'Fable 5', 'Sonnet 4.5', 'Opus 5.5', 'gpt-6-astra', 'claude-3-5-sonnet'],
  );
});

test('sessions: in colour only what is for somebody; what works, is done or ended stays grey', () => {
  const tones = Object.fromEntries(STATUSES.map((status) => [status, sessionState(session(status), false, en).tone]));
  assert.deepEqual(tones, { permission: 'warning', waiting: 'info', working: 'neutral', done: 'neutral', unknown: 'neutral', ended: 'neutral' });
  assert.deepEqual(sessionState(session('done'), true, en), { tone: 'success', icon: 'check-circle', text: 'Newly done' });
  assert.equal(sessionState(session('unknown'), false, en).text, 'Unknown');
  assert.deepEqual(
    (['question', 'plan', 'input', 'permission'] as const).map((waitingFor) => sessionState(session('waiting', { waitingFor }), false, en).text),
    [en.waitingFor.question, en.waitingFor.plan, en.waitingFor.input, en.waitingFor.permission],
  );
});

test('sessions: one that stopped at a blocked action names the tool, of an MCP tool without its server', () => {
  const at = (name: string, texts: typeof en) => sessionState(session('waiting', { waitingFor: 'blocked', denied: { name, at: 1 } }), false, texts);
  assert.deepEqual(at('Bash', en), { tone: 'info', icon: 'info-circle', text: 'Blocked: Bash' });
  assert.equal(at('Bash', languages[1]!).text, 'Blockiert: Bash');
  assert.equal(at('mcp__a_server__send_message', en).text, 'Blocked: send_message');
  assert.equal(at('mcp__a_server', en).text, 'Blocked: mcp__a_server', 'no name of its own, so the whole one');
  assert.equal(at('a'.repeat(32), en).text, `Blocked: ${'a'.repeat(32)}`);
  assert.equal(at('a'.repeat(33), en).text, `Blocked: ${'a'.repeat(31)}…`);
  // What was turned down earlier says nothing about a session that waits for something else.
  assert.equal(sessionState(session('waiting', { waitingFor: 'question', denied: { name: 'Bash', at: 1 } }), false, en).text, 'Question');
  assert.equal(sessionState(session('done', { denied: { name: 'Bash', at: 1 } }), false, en).text, 'Done');
});

test('checks of a pull request: passed is good, failed an error, running and none without judgement', () => {
  const tones = Object.fromEntries(CHECKS.map((checks) => [checks, checksState(checks, en).tone]));
  assert.deepEqual(tones, { passing: 'success', failing: 'danger', pending: 'neutral', none: 'neutral' });
});

test('checks stand as an icon alone in the list: each but "none" has one, and the word stays', () => {
  const icons = Object.fromEntries(CHECKS.map((checks) => [checks, checksState(checks, en).icon]));
  assert.deepEqual(icons, { passing: 'check-circle', failing: 'exclamation-circle', pending: 'pending', none: null });
  for (const texts of languages) {
    for (const checks of CHECKS) assert.ok(checksState(checks, texts).text.length > 0, 'the word becomes the icon\'s name');
  }
});

test('every agent says whose it is, all alike, with a short time', () => {
  for (const texts of languages) assert.deepEqual(texts.providers, { claude: 'Claude', codex: 'Codex', cursor: 'Cursor' });
  assert.equal(elapsed(500, en), 'now');
  assert.equal(elapsed(12_000, en), '12 s');
  assert.equal(elapsed(4 * 60_000 + 5_000, en), '4 min');
  assert.equal(elapsed(2 * 3_600_000, languages[1]!), '2 h');
  assert.equal(elapsed(0, languages[1]!), 'jetzt');
});

test('from two days on, times are in days', () => {
  const [h, de] = [3_600_000, languages[1]!];
  assert.deepEqual([47 * h, 48 * h, 149 * h].map((ms) => elapsed(ms, en)), ['47 h', '2 days', '6 days']);
  assert.deepEqual([47 * h, 48 * h, 149 * h].map((ms) => ago(ms, de)), ['vor 47 h', 'vor 2 Tagen', 'vor 6 Tagen']);
  assert.equal(de.since(elapsed(72 * h, de)), 'seit 3 Tagen');
});

test('the titles say who waits, is newly done and works, and since when; what is none is left out', () => {
  const de = languages[1]!;
  assert.equal(en.agentsSummary({ waiting: 2, failed: 0, newlyDone: 1, working: 4 }), '2 waiting · 1 newly done · 4 working');
  assert.deepEqual([1, 2].map((failed) => en.agentsSummary({ waiting: 0, failed, newlyDone: 0, working: 1 })), ['1 error · 1 working', '2 errors · 1 working']);
  assert.equal(de.agentsSummary({ waiting: 1, failed: 0, newlyDone: 0, working: 1 }), '1 wartet · 1 arbeitet');
  assert.equal(de.agentsSummary({ waiting: 1, failed: 2, newlyDone: 1, working: 0 }), '1 wartet · 2 Fehler · 1 neu fertig');
  assert.equal(de.agentsSummary({ waiting: 0, failed: 0, newlyDone: 0, working: 0 }), '');
  assert.deepEqual([de.waitingSummary(1, null), de.waitingSummary(1, '4 min'), de.waitingSummary(2, '3 Tage')], ['1', '1 · seit 4 min', '2 · am längsten seit 3 Tagen']);
  assert.deepEqual([de.restingMore(4, 0), de.restingMore(4, 1)], ['4 beendet oder in Ruhe', '4 beendet oder in Ruhe · 1 neu fertig']);
});

test('the hub: connected says nothing, disconnected is an error that says how to fix it', () => {
  assert.equal(hubState(true, en), null);
  assert.deepEqual(hubState(false, en), {
    title: 'Hub disconnected, reconnecting',
    fix: 'If it does not come back, start it again: `stellwerk restart` on Windows, `stellwerk serve` on macOS and Linux. Then reload the display.',
  });
});

test('every state in both languages has its icon and a word, never colour alone', () => {
  for (const texts of languages) {
    for (const status of STATUSES) for (const newlyDone of [false, true]) assertSpoken(sessionState(session(status), newlyDone, texts));
    for (const checks of CHECKS) assertSpoken(checksState(checks, texts));
    for (const reason of Object.values(texts.waitingFor)) assertSpoken(state('info', reason));
    for (const status of ['down', 'pending'] as const) assertSpoken(monitorState(status, texts));
  }
});

test('monitors: down is an error, pending (Uptime Kuma tries again) needs attention', () => {
  assert.deepEqual(monitorState('down', en), { tone: 'danger', icon: 'exclamation-circle', text: 'Down' });
  assert.deepEqual(monitorState('pending', languages[1]!), { tone: 'warning', icon: 'exclamation-triangle', text: 'Prüft erneut' });
  assert.deepEqual([en.monitorsUp(35, 0), en.monitorsUp(35, 1)], ['35 up', '35 others up']);
  assert.deepEqual([languages[1]!.monitorsUp(35, 0), languages[1]!.monitorsUp(35, 1)], ['35 in Ordnung', '35 weitere in Ordnung']);
  // How long, as far as the hub saw it; nothing when it was already failing at the first answer.
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: 0 }, 4 * 60_000 + 5_000, en), 'for 4 min');
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: 0 }, 13_000, languages[1]!), 'seit 13 s');
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: null }, 13_000, en), '');
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: 0 }, 500, languages[1]!), 'jetzt');
});

test('a session is named by its title over its project; a chat without a project shows no second line', () => {
  assert.deepEqual(naming('cockpit-image-update-monitor', 'image-update-monitor', 'abc12345xyz'), { name: 'image-update-monitor', project: 'cockpit-image-update-monitor' });
  assert.deepEqual(naming('stellwerk', 'stellwerk', 'abc12345xyz'), { name: 'stellwerk', project: '' }, 'title and project alike: once');
  assert.deepEqual(naming('Azentrius', null, 'abc12345xyz'), { name: 'Azentrius', project: '' }, 'no title yet: the project');
  assert.deepEqual(naming('', 'Webseite prüfen', 'abc12345xyz'), { name: 'Webseite prüfen', project: '' }, 'kept without a project');
  assert.deepEqual(naming('', null, 'abc12345xyz'), { name: 'abc12345', project: '' }, 'nothing known: the start of the id');
});

test('sessions of the same name are told apart, by their folder or since when they are known; others need nothing', () => {
  const noon = new Date(2026, 11, 28, 12).getTime();
  const one = (id: string, title: string | null, folder: string, startedAt: number | null) => ({ id, title, project: folder, cwd: `C:\\Projects\\${folder}`, startedAt });
  const apart = (...sessions: Array<ReturnType<typeof one>>) => Object.fromEntries(tellApart(sessions, noon, en));
  const hour = 3_600_000;
  assert.deepEqual(apart(one('a', 'Import', 'shop', noon), one('b', 'Export', 'shop', noon)), {}, 'different names');
  assert.deepEqual(apart(one('a', 'Import', 'shop', noon), one('b', 'Import', 'pipeline', noon)), { a: 'shop', b: 'pipeline' });
  assert.deepEqual(apart(one('a', null, 'shop', noon - 2 * hour), one('b', null, 'shop', noon - hour)), { a: 'since 10:00', b: 'since 11:00' });
  assert.deepEqual(apart(one('a', null, 'shop', noon - hour), one('b', 'shop', 'other', noon)), { a: 'since 11:00', b: 'other' }, 'the name is not said twice');
  assert.deepEqual(
    apart(one('a', null, 'shop', noon - 48 * hour), one('b', null, 'shop', noon - 240 * hour), one('c', null, 'shop', noon)),
    { a: `since ${en.weekday(noon - 48 * hour)} ${clock(noon)}`, b: `since ${en.day(noon - 240 * hour)}`, c: 'since 12:00' },
  );
  // Known since the same minute, or since nobody knows when: the end of the id, whose start Codex' sessions share.
  assert.deepEqual(apart(one('019a77c2-1111', null, 'shop', noon), one('019a77c2-2222', null, 'shop', noon + 5_000), one('019a77c2-3333', null, 'shop', null)), {
    '019a77c2-1111': '1111',
    '019a77c2-2222': '2222',
    '019a77c2-3333': '3333',
  });
  assert.equal(tellApart([one('a', null, 'shop', noon), one('b', null, 'shop', noon - hour)], noon, languages[1]!).get('b'), 'seit 11:00');
});

test('a compaction is said once it lasts, and never in place of what waits for somebody', () => {
  const at = (status: SessionStatus, compacting: number | null, now: number) => compacts({ status, compacting }, now);
  assert.deepEqual([at('working', 1000, 2999), at('working', 1000, 3000), at('done', 1000, 3000), at('working', null, 3000)], [false, true, true, false]);
  assert.deepEqual([at('permission', 1000, 9000), at('waiting', 1000, 9000), at('ended', 1000, 9000)], [false, false, false]);
});

test("whose agent: the provider's name, and Codex CLI for Codex' command line, whose cards say the terminal", () => {
  const de = languages[1]!;
  assert.equal(providerName('codex', false, en), 'Codex');
  assert.equal(providerName('codex', true, en), 'Codex CLI');
  assert.equal(providerName('claude', false, de), 'Claude');
  // Where it opens: the agent's own app, or T3 Code, which runs both.
  assert.equal(appName({ provider: 'claude', terminal: false, inT3: false }, en), 'Claude');
  for (const provider of ['claude', 'codex'] as const) assert.equal(appName({ provider, terminal: false, inT3: true }, de), 'T3 Code');
  assert.deepEqual([en.inApp, en.inTerminal, de.inApp, de.inTerminal], ['In the app', 'In the terminal', 'In der App', 'Im Terminal']);
});
