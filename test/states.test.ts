// The display's states in the design system's language: each kind with its fixed icon, always with a word.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChecksState, SessionStatus } from '../src/shared/protocol.js';
import { pickTexts } from '../ui/src/i18n.ts';
import { elapsed } from '../ui/src/time.ts';
import { ICONS } from '../ui/src/icons.ts';
import { modelName, naming, providerName } from '../ui/src/naming.ts';
import { checksState, failingFor, hubState, modeState, monitorState, sessionState, state, type State } from '../ui/src/states.ts';

const languages = ['en', 'de'].map((lang) => pickTexts([lang]).texts);
const en = languages[0]!;
const STATUSES: SessionStatus[] = ['permission', 'waiting', 'working', 'done', 'unknown', 'ended'];
const CHECKS: ChecksState[] = ['passing', 'failing', 'pending', 'none'];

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
    assert.ok(s.icon === null || s.icon === 'ban' || s.icon === 'pending', `neutral states go without an icon, with ban or pending: ${s.icon}`);
  } else {
    assert.equal(s.icon, FIXED_ICON[s.tone], `${s.tone} has its fixed icon`);
  }
  if (s.icon) assert.ok(s.icon in ICONS);
}

test('sessions: a finished turn says when it was stopped or left something running, without judgement', () => {
  for (const texts of languages) {
    const stopped = sessionState('done', texts, { stopped: 'user', background: 0 });
    const running = sessionState('done', texts, { stopped: null, background: 2 });
    assert.deepEqual([stopped.tone, stopped.icon, running.tone, running.icon], ['neutral', 'ban', 'neutral', 'pending']);
    assert.equal(new Set([stopped.text, running.text, sessionState('done', texts, { stopped: null, background: 0 }).text]).size, 3);
    // While it works or waits, how the turn before ended says nothing.
    assert.equal(sessionState('waiting', texts, { stopped: null, background: 1 }).text, texts.status.waiting);
  }
});

test('modes: those in which requests pass Stellwerk by need attention, asking gets no label', () => {
  const tones = (['default', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions', 'auto_review'] as const).map((mode) => modeState(mode, en)?.tone);
  assert.deepEqual(tones, [undefined, 'info', 'warning', 'warning', 'warning', 'warning', 'warning']);
  assert.equal(modeState(null, en), null);
});

test('models read as people say them; names of another form stay as they are', () => {
  assert.deepEqual(
    ['claude-opus-5-6', 'claude-haiku-5-5', 'claude-fable-5', 'claude-sonnet-4-5-20250929', 'claude-opus-5-5[1m]', 'gpt-6-astra', 'claude-3-5-sonnet'].map(modelName),
    ['Opus 5.6', 'Haiku 5.5', 'Fable 5', 'Sonnet 4.5', 'Opus 5.5', 'gpt-6-astra', 'claude-3-5-sonnet'],
  );
});

test('sessions: waiting for approval needs attention, waiting for you is a note, working is good', () => {
  const tones = Object.fromEntries(STATUSES.map((status) => [status, sessionState(status, en).tone]));
  assert.deepEqual(tones, { permission: 'warning', waiting: 'info', working: 'success', done: 'neutral', unknown: 'neutral', ended: 'neutral' });
  assert.equal(sessionState('ended', en).icon, 'ban');
  assert.equal(sessionState('unknown', en).icon, null);
  assert.equal(sessionState('unknown', en).text, 'Unknown');
  assert.equal(sessionState('done', en).icon, null);
  assert.equal(sessionState('permission', en).text, 'Waiting for approval');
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
  for (const texts of languages) assert.deepEqual(texts.providers, { claude: 'Claude', codex: 'Codex' });
  assert.equal(elapsed(500, en), 'now');
  assert.equal(elapsed(12_000, en), '12 s');
  assert.equal(elapsed(4 * 60_000 + 5_000, en), '4 min');
  assert.equal(elapsed(2 * 3_600_000, languages[1]!), '2 h');
  assert.equal(elapsed(0, languages[1]!), 'jetzt');
});

test('the hub: connected is good, disconnected an error that says how to fix it', () => {
  assert.deepEqual(hubState(true, en), { tone: 'success', icon: 'check-circle', text: 'Hub connected' });
  assert.deepEqual(hubState(false, en), {
    title: 'Hub disconnected, reconnecting',
    fix: 'If it does not come back, start the task "Stellwerk hub" and reload the display.',
  });
});

test('every state in both languages has its icon and a word, never colour alone', () => {
  for (const texts of languages) {
    for (const status of STATUSES) assertSpoken(sessionState(status, texts));
    for (const checks of CHECKS) assertSpoken(checksState(checks, texts));
    const connected = hubState(true, texts);
    assert.ok(!('fix' in connected), 'a state, not a problem');
    assertSpoken(connected);
    for (const reason of Object.values(texts.waitingFor)) assertSpoken(state('info', reason));
    for (const status of ['down', 'pending'] as const) assertSpoken(monitorState(status, texts));
    assertSpoken(state('success', texts.monitorsUp(35)));
  }
});

test('monitors: down is an error, pending (Uptime Kuma tries again) needs attention', () => {
  assert.deepEqual(monitorState('down', en), { tone: 'danger', icon: 'exclamation-circle', text: 'Down' });
  assert.deepEqual(monitorState('pending', languages[1]!), { tone: 'warning', icon: 'exclamation-triangle', text: 'Prüft erneut' });
  assert.equal(en.monitorsUp(35), '35 up');
  assert.equal(languages[1]!.monitorsUp(35), '35 in Ordnung');
  // How long, as far as the hub saw it; nothing when it was already failing at the first answer.
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: 0 }, 4 * 60_000 + 5_000, en), 'for 4 min');
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: 0 }, 13_000, languages[1]!), 'seit 13 s');
  assert.equal(failingFor({ id: '1', name: 'Server', status: 'down', since: null }, 13_000, en), '');
});

test('a session is named by its title over its project; a chat without a project shows no second line', () => {
  assert.deepEqual(naming('cockpit-image-update-monitor', 'image-update-monitor', 'abc12345xyz'), { name: 'image-update-monitor', project: 'cockpit-image-update-monitor' });
  assert.deepEqual(naming('stellwerk', 'stellwerk', 'abc12345xyz'), { name: 'stellwerk', project: '' }, 'title and project alike: once');
  assert.deepEqual(naming('Azentrius', null, 'abc12345xyz'), { name: 'Azentrius', project: '' }, 'no title yet: the project');
  assert.deepEqual(naming('', 'Webseite prüfen', 'abc12345xyz'), { name: 'Webseite prüfen', project: '' }, 'kept without a project');
  assert.deepEqual(naming('', null, 'abc12345xyz'), { name: 'abc12345', project: '' }, 'nothing known: the start of the id');
});

test("whose agent: the provider's name, and Codex CLI for Codex' command line, whose cards say the terminal", () => {
  const de = languages[1]!;
  assert.equal(providerName('codex', false, en), 'Codex');
  assert.equal(providerName('codex', true, en), 'Codex CLI');
  assert.equal(providerName('claude', false, de), 'Claude');
  assert.deepEqual([en.inApp, en.inTerminal, de.inApp, de.inTerminal], ['In the app', 'In the terminal', 'In der App', 'Im Terminal']);
});
