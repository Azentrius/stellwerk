// What the display may open: the links the hub builds and the only forms it hands to the system.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import type { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { APP_SESSION, isOpenableLink, issueLink, linkOpener, monitorLink, openWithSystem, pullLink, sessionLink } from '../src/hub/links.ts';

const CODEX = '01a16862-8f6e-75f1-bd2e-ebb5eba616ff';
const APP = 'local_a50b48e9-658d-487b-b484-a0fec652f2bf';
const OUTSIDE_T3 = { inT3: false, t3Thread: null };
const ENVIRONMENT = '0f5b1a52-3c1d-4f0e-9a77-5d2f1c7e8b90';
const THREAD = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

test('a Claude session opens in the desktop app by the id the app gave it; without one, nowhere', () => {
  assert.equal(sessionLink({ ...OUTSIDE_T3, id: 'f3c1e9d2-0000-4000-8000-000000000001', provider: 'claude', terminal: false, appSession: APP }), `claude://claude.ai/epitaxy/${APP}`);
  assert.equal(sessionLink({ ...OUTSIDE_T3, id: 'f3c1e9d2-0000-4000-8000-000000000001', provider: 'claude', terminal: false, appSession: null }), null, 'Claude Code in a terminal');
  for (const forged of ['local_', 'local_a b', 'local_x/../../evil', 'https://example.com', `${APP}&x=1`, 'local_"x"', `local_${'a'.repeat(65)}`]) {
    assert.equal(APP_SESSION.test(forged), false, forged);
    assert.equal(sessionLink({ ...OUTSIDE_T3, id: 's', provider: 'claude', terminal: false, appSession: forged }), null, forged);
  }
});

test("a Codex chat opens in the Codex app by its thread; Codex' command line and odd ids open nothing", () => {
  assert.equal(sessionLink({ ...OUTSIDE_T3, id: CODEX, provider: 'codex', terminal: false, appSession: null }), `codex://threads/${CODEX}`);
  assert.equal(sessionLink({ ...OUTSIDE_T3, id: CODEX, provider: 'codex', terminal: true, appSession: null }), null, 'runs in a terminal');
  for (const id of ['codex-1', `${CODEX}/x`, CODEX.toUpperCase(), ` ${CODEX}`]) {
    assert.equal(sessionLink({ ...OUTSIDE_T3, id, provider: 'codex', terminal: false, appSession: null }), null, id);
  }
  // A Codex session's app id, should one come, counts for nothing.
  assert.equal(sessionLink({ ...OUTSIDE_T3, id: 'x', provider: 'codex', terminal: false, appSession: APP }), null);
});

test('a session of T3 Code opens its thread there, in the desktop app or on the page of this computer', () => {
  const claude = { id: 's', provider: 'claude', terminal: false, appSession: null, inT3: true, t3Thread: THREAD } as const;
  const inApp = { environment: ENVIRONMENT, port: 3773, open: 'app' } as const;
  assert.equal(sessionLink(claude, inApp), `t3code://threads/${ENVIRONMENT}/${THREAD}`);
  assert.equal(sessionLink(claude, { ...inApp, open: 'browser' }), `http://127.0.0.1:3773/${ENVIRONMENT}/${THREAD}`);
  for (const open of ['app', 'browser'] as const) assert.equal(isOpenableLink(sessionLink(claude, { ...inApp, open })!), true);
  assert.equal(sessionLink(claude), null, 'not set up');
  // Codex does not tell its thread there, and the Codex app would be the wrong place.
  assert.equal(sessionLink({ id: CODEX, provider: 'codex', terminal: false, appSession: null, inT3: true, t3Thread: null }, inApp), null);
  for (const forged of ['', 'thread:delegated-task:1', `${THREAD}?prompt=x`, `${THREAD}#x`, `../${THREAD}`, THREAD.toUpperCase()]) {
    assert.equal(sessionLink({ ...claude, t3Thread: forged }, inApp), null, forged);
    assert.equal(sessionLink(claude, { ...inApp, environment: forged }), null, forged);
  }
  for (const port of [0, 70_000, 1.5]) assert.equal(sessionLink(claude, { ...inApp, open: 'browser', port }), null, String(port));
  for (const link of [
    `t3code://threads/${ENVIRONMENT}/${THREAD}?prompt=x`,
    `t3code://threads/${ENVIRONMENT}`,
    `t3code://pair/${ENVIRONMENT}/${THREAD}`,
    `http://127.0.0.1:3773/${ENVIRONMENT}/${THREAD}?prompt=x`,
    `http://127.0.0.1:3773/pair#token=x`,
    `http://127.0.0.2:3773/${ENVIRONMENT}/${THREAD}`,
    `http://localhost:3773/${ENVIRONMENT}/${THREAD}`,
  ]) {
    assert.equal(isOpenableLink(link), false, link);
  }
});

test('a pull request opens on github.com, only with plain names and a number', () => {
  assert.equal(pullLink('Azentrius', 'stellwerk', 57), 'https://github.com/Azentrius/stellwerk/pull/57');
  assert.equal(pullLink('example', 'shop-api.v2_x', 1), 'https://github.com/example/shop-api.v2_x/pull/1');
  assert.equal(pullLink('example', '../evil', 1), null);
  assert.equal(pullLink('example', 'a b', 1), null);
  assert.equal(pullLink('exa/mple', 'shop', 1), null);
  assert.equal(pullLink('example', 'shop', 0), null);
  assert.equal(pullLink('example', 'shop', 1.5), null);
});

test('an issue opens on github.com the same way', () => {
  assert.equal(issueLink('Azentrius', 'stellwerk', 12), 'https://github.com/Azentrius/stellwerk/issues/12');
  assert.equal(issueLink('example', '../evil', 1), null);
  assert.equal(issueLink('example', 'shop', 0), null);
  assert.equal(isOpenableLink('https://github.com/Azentrius/stellwerk/issues/12'), true);
  assert.equal(isOpenableLink('https://github.com/Azentrius/stellwerk/issues/12#comment'), false);
  assert.equal(isOpenableLink('https://github.com/Azentrius/stellwerk/issues'), false);
});

test('the system gets only these forms, whole', () => {
  for (const link of [`claude://claude.ai/epitaxy/${APP}`, `codex://threads/${CODEX}`, 'https://github.com/Azentrius/stellwerk/pull/57']) {
    assert.equal(isOpenableLink(link), true, link);
  }
  for (const link of [
    'https://github.com/Azentrius/stellwerk/pull/57/files',
    'https://github.com.evil.example/a/b/pull/1',
    'http://github.com/a/b/pull/1',
    `claude://claude.ai/epitaxy/${APP} --x`,
    'claude://code/new?source=x',
    'codex://settings',
    'file:///C:/Windows/System32/calc.exe',
    'calc.exe',
    '',
  ]) {
    assert.equal(isOpenableLink(link), false, link);
  }
});

test("a failing monitor opens its page in Uptime Kuma, at the address set up, only by its numeric id", () => {
  assert.equal(monitorLink('http://192.0.2.10:3001', '7'), 'http://192.0.2.10:3001/dashboard/7');
  assert.equal(monitorLink('https://kuma.example.org', '12'), 'https://kuma.example.org/dashboard/12');
  for (const id of ['0', '07', '-1', '1a', '1/../2', '']) assert.equal(monitorLink('http://192.0.2.10:3001', id), null, id);
  for (const origin of ['ftp://192.0.2.10', 'http://user:pw@192.0.2.10', 'http://192.0.2.10/kuma', 'not a url']) assert.equal(monitorLink(origin, '7'), null, origin);
  assert.equal(isOpenableLink('http://192.0.2.10:3001/dashboard/7'), true);
  assert.equal(isOpenableLink('http://192.0.2.10:3001/dashboard/7?x=1'), false);
  assert.equal(isOpenableLink('javascript:alert(1)//dashboard/7'), false);
});

/** Stands in for spawn: records what would be started, starts nothing. */
function recorder() {
  const started: { program: string; args: readonly string[]; options: Record<string, unknown> }[] = [];
  const child = Object.assign(new EventEmitter(), { unref: () => {} });
  const start = ((program: string, args: readonly string[], options: Record<string, unknown>) => {
    started.push({ program, args, options });
    return child;
  }) as unknown as typeof spawn;
  return { started, child, start };
}

test('each system opens a link with its own program at a fixed place, the link as the only argument and no shell', () => {
  const link = 'https://github.com/Azentrius/stellwerk/pull/57';
  const programs = { win32: 'D:\\Windows\\explorer.exe', darwin: '/usr/bin/open', linux: '/usr/bin/xdg-open' };
  for (const [platform, program] of Object.entries(programs) as [NodeJS.Platform, string][]) {
    const { started, start } = recorder();
    // PATH and BROWSER say nothing about which program is started.
    openWithSystem(link, () => {}, { platform, env: { SystemRoot: 'D:\\Windows', PATH: '/evil', BROWSER: 'evil' }, start });
    assert.deepEqual(started, [{ program, args: [link], options: { detached: true, stdio: 'ignore', windowsHide: true } }], platform);
  }
  assert.equal(linkOpener('win32', {}), 'C:\\Windows\\explorer.exe');
  assert.equal(linkOpener('freebsd', {}), null);
  const { started, start } = recorder();
  assert.throws(() => openWithSystem(link, () => {}, { platform: 'freebsd', start }), /Windows, macOS and Linux only/);
  for (const forged of [`${link};id`, `${link} --x`, '-a Calculator', '--help', 'file:///etc/passwd', `claude://claude.ai/epitaxy/${APP}$(id)`, `${link}\n`]) {
    for (const platform of Object.keys(programs) as NodeJS.Platform[]) assert.throws(() => openWithSystem(forged, () => {}, { platform, start }), /Not a link/, forged);
  }
  assert.deepEqual(started, []);
});

test('a link that could not be opened is logged; explorer.exe ends with 1 also when it was', () => {
  const link = 'https://github.com/Azentrius/stellwerk/pull/57';
  const logged = (platform: NodeJS.Platform, event: string, value: unknown) => {
    const lines: string[] = [];
    const { child, start } = recorder();
    openWithSystem(link, (line) => lines.push(line), { platform, env: {}, start });
    child.emit(event, value);
    return lines;
  };
  assert.deepEqual(logged('linux', 'exit', 3), [`Could not open ${link}: /usr/bin/xdg-open ended with 3.`]);
  assert.deepEqual(logged('darwin', 'exit', 1), [`Could not open ${link}: /usr/bin/open ended with 1.`]);
  assert.deepEqual(logged('linux', 'exit', 0), []);
  assert.deepEqual(logged('win32', 'exit', 1), []);
  assert.deepEqual(logged('linux', 'error', new Error('spawn /usr/bin/xdg-open ENOENT')), [`Could not open ${link}: spawn /usr/bin/xdg-open ENOENT`]);
});
