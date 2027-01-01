// T3 Code: what it takes to open one of its threads with a tap. T3 Code names its environment (a fixed UUID of
// this installation) to anyone who reaches its port, without signing in; `stellwerk t3code install` asks for it
// once and keeps it in config.json. The hub itself never asks T3 Code anything and has no token for it.
//
// SPDX-License-Identifier: Apache-2.0

import * as z from 'zod';
import { HOST } from '../config.ts';
import { T3_ID } from '../hub/links.ts';

/** Where T3 Code's desktop app serves its page. */
export const T3_PORT = 3773;
export const T3_ENVIRONMENT_PATH = '/.well-known/t3/environment';
const TIMEOUT_MS = 5_000;
const MAX_ANSWER_BYTES = 64 * 1024;

const answer = z.object({ environmentId: z.string().regex(T3_ID) });

/** The environment of the T3 Code that runs at this port of this computer; throws with what to do. */
export async function t3Environment(port: number, ask: typeof fetch = fetch): Promise<string> {
  const address = `http://${HOST}:${port}${T3_ENVIRONMENT_PATH}`;
  let text = '';
  try {
    const response = await ask(address, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status !== 200) throw new Error(`it answered with ${response.status}`);
    const decoder = new TextDecoder();
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > MAX_ANSWER_BYTES) throw new Error('its answer is too long');
      text += decoder.decode(chunk, { stream: true });
    }
  } catch (err) {
    throw new Error(`T3 Code does not answer on ${HOST}:${port} (${(err as Error).message}). Start it and try again, or name its port with --port. Nothing saved.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const environment = answer.safeParse(parsed);
  if (!environment.success) throw new Error(`What answers on ${HOST}:${port} does not name an environment as T3 Code does. Nothing saved.`);
  return environment.data.environmentId;
}
