// What Cursor's forwarder reports (cursor/hook.ts; probed 2027-01-02 with Cursor 3.37.16): checked, and turned
// into the shape the board knows from the other agents. Status only: nothing that arrives here can ask for a
// permission, whatever it calls itself.
//
// What differs: every turn ends with one `stop`, which says how; the answer's text comes in an event of its own
// just before it; no event says that Cursor waits for somebody, and none that a chat or the app was closed (its
// `sessionEnd` did not come in the probe and is taken if it ever does).
//
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import type { HookEvent } from './hook-input.ts';

const common = {
  session_id: z.string().min(1).max(200),
  /** The first folder of its window; a chat without one has none. */
  folder: z.string().max(4096).optional(),
  model: z.string().max(200).optional(),
};

const report = z.discriminatedUnion('hook_event_name', [
  z.object({ hook_event_name: z.literal('beforeSubmitPrompt'), ...common }),
  z.object({ hook_event_name: z.literal('afterAgentResponse'), ...common, text: z.string().max(100_000).optional() }),
  z.object({ hook_event_name: z.literal('stop'), ...common, status: z.string().max(100).optional() }),
  z.object({ hook_event_name: z.literal('sessionEnd'), ...common }),
]);

export type CursorParseResult =
  | {
      ok: true;
      /** In the board's shape. */
      event: HookEvent;
      /** What the agent answered, for the end of its turn; null for any other event. */
      answer: string | null;
    }
  | { ok: false; error: string };

export function parseCursorInput(body: unknown): CursorParseResult {
  const parsed = report.safeParse(body);
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) };
  const data = parsed.data;
  const base = { session_id: data.session_id, cwd: data.folder === undefined ? undefined : folderPath(data.folder), model: data.model };
  const ok = (event: HookEvent, answer: string | null = null): CursorParseResult => ({ ok: true, event, answer });
  switch (data.hook_event_name) {
    case 'beforeSubmitPrompt':
      return ok({ ...base, hook_event_name: 'UserPromptSubmit' });
    case 'afterAgentResponse':
      return ok({ ...base, hook_event_name: 'afterAgentResponse', other: true } as HookEvent, data.text ?? '');
    case 'sessionEnd':
      return ok({ ...base, hook_event_name: 'SessionEnd' });
    case 'stop':
      if (data.status === 'aborted') return ok({ ...base, hook_event_name: 'Interrupt' });
      if (data.status === 'error') return ok({ ...base, hook_event_name: 'StopFailure' });
      return ok({ ...base, hook_event_name: 'Stop' });
  }
}

/** A folder as Windows writes it: Cursor names them as paths of a URL there ("/c:/Users/dev/app"). */
function folderPath(folder: string): string {
  const drive = /^\/([a-z]):(?=\/|$)/i.exec(folder);
  return drive ? `${drive[1]!.toUpperCase()}:${folder.slice(3).replaceAll('/', '\\')}` : folder;
}
