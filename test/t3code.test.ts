// T3 Code: what `stellwerk t3code install` takes from it and what it keeps, against a stand-in server.
//
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type net from 'node:net';
import { after, describe, test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { T3_ENVIRONMENT_PATH, t3Environment } from '../src/setup/t3code.ts';
import { machine } from './support/machine.ts';

const ENVIRONMENT = '0f5b1a52-3c1d-4f0e-9a77-5d2f1c7e8b90';
const servers: http.Server[] = [];
after(() => servers.forEach((server) => server.close()));

/** What answers in T3 Code's place; every address asked for is noted. */
async function standIn(answer: (res: http.ServerResponse) => void): Promise<{ port: number; asked: string[] }> {
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    answer(res);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as net.AddressInfo).port, asked };
}
const says = (value: unknown) => (res: http.ServerResponse) => void res.setHeader('Content-Type', 'application/json').end(typeof value === 'string' ? value : JSON.stringify(value));

describe('the environment T3 Code names', () => {
  test('is asked for once, at one address, and only its id is taken', async () => {
    const { port, asked } = await standIn(says({ environmentId: ENVIRONMENT, label: 'DESK', serverVersion: '0.1.18' }));
    assert.equal(await t3Environment(port), ENVIRONMENT);
    assert.deepEqual(asked, [`GET ${T3_ENVIRONMENT_PATH}`]);
  });

  test('is not taken from an answer of another form', async () => {
    for (const value of ['<html></html>', '', [], {}, { environmentId: 7 }, { environmentId: `${ENVIRONMENT}?prompt=x` }, { environmentId: '../x' }, { environmentId: ENVIRONMENT.toUpperCase() }]) {
      const { port } = await standIn(says(value));
      await assert.rejects(t3Environment(port), /does not name an environment.*Nothing saved/, JSON.stringify(value));
    }
  });

  test('not from a redirect, an error or an endless answer either', async () => {
    const other = await standIn(says({ environmentId: ENVIRONMENT }));
    const redirect = await standIn((res) => void res.writeHead(302, { Location: `http://127.0.0.1:${other.port}${T3_ENVIRONMENT_PATH}` }).end());
    await assert.rejects(t3Environment(redirect.port), /does not answer/);
    assert.deepEqual(other.asked, [], 'the redirect is not followed');
    await assert.rejects(t3Environment((await standIn((res) => void res.writeHead(404).end())).port), /answered with 404/);
    await assert.rejects(t3Environment((await standIn(says({ environmentId: ENVIRONMENT, more: 'x'.repeat(100_000) }))).port), /too long/);
  });
});

describe('stellwerk t3code', () => {
  test('keeps how a tap opens a thread, says so in the status, and forgets it again', async () => {
    const { port } = await standIn(says({ environmentId: ENVIRONMENT }));
    await machine(async (m) => {
      const kept = () => loadConfig(m.paths.configFile).t3Code;
      assert.match((await m.run('status')).output, /ok {2}T3 Code: a tap opens no threads/);

      const first = await m.run('t3code', 'install', '--port', String(port));
      assert.equal(first.status, 0, first.output);
      assert.deepEqual(kept(), { environment: ENVIRONMENT, port, open: 'app' });
      assert.match(first.output, /in its desktop app.*\n.*Restart the hub/s);

      const browser = await m.run('t3code', 'install', '--open', 'browser');
      assert.equal(browser.status, 0, browser.output);
      assert.deepEqual(kept(), { environment: ENVIRONMENT, port, open: 'browser' }, 'the port named before stays');
      assert.match(browser.output, /paired with T3 Code once/);
      assert.match((await m.run('status')).output, /ok {2}T3 Code: a tap opens its threads in the browser/);

      for (const wrong of [['--open', 'everywhere'], ['--port', '0'], ['--port', '70000'], ['--port', '80/x']]) {
        assert.notEqual((await m.run('t3code', 'install', ...wrong)).status, 0, wrong.join(' '));
      }
      assert.equal(kept()?.open, 'browser', 'a mistake changes nothing');

      assert.equal((await m.run('t3code', 'uninstall')).status, 0);
      assert.equal(kept(), undefined);
      assert.ok(!fs.readFileSync(m.paths.configFile, 'utf8').includes('t3Code'));
      assert.match((await m.run('t3code', 'uninstall')).output, /^Nothing to change\.\n$/);
    });
  });
});
