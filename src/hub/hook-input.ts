// Checks the JSON Claude Code posts to the hook endpoint. Fields Stellwerk does not use are dropped
// without complaint, because the input of some events is not fully documented.
//
// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';

const text = (max: number) => z.string().max(max);

/** Something extra an event carries: in a shape Stellwerk does not know it is left out, the event still counts. */
const extra = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

const common = {
  session_id: z.string().min(1).max(200),
  cwd: text(4096).optional(),
  session_title: text(1000).optional(),
  /** Present when the event comes from a subagent. */
  agent_id: text(200).optional(),
  agent_type: text(200).optional(),
  /** The session's transcript; the hub reads only the token counts of its last answer from it. */
  transcript_path: text(4096).optional(),
  /** How the session runs (tool, permission and turn-end events since Claude Code 2.1.345; the mode always). */
  model: extra(text(200)),
  effort: extra(z.object({ level: extra(text(50)) })),
  permission_mode: extra(text(50)),
  /** The model's window; the desktop app may count with a smaller one (claudeWindowOfHook in plans.ts). */
  context_window: extra(z.object({ context_window_size: extra(z.number().int().min(1000).max(1_000_000_000)) })),
};

const toolName = z.string().min(1).max(500);
const toolInput = z.record(z.string(), z.unknown());

const knownEvent = z.discriminatedUnion('hook_event_name', [
  z.object({ hook_event_name: z.literal('UserPromptSubmit'), ...common }),
  z.object({
    hook_event_name: z.literal('Stop'),
    ...common,
    /** What still runs in the background. Only its state is kept, not the command. */
    background_tasks: extra(z.array(z.object({ status: extra(text(50)) })).max(1000)),
    /** The turn's last answer. The hub keeps only its last words (last-words.ts), and only in memory. */
    last_assistant_message: extra(z.string()),
  }),
  // The turn ended at an error; it comes in place of Stop. Of the error its kind is kept and, in memory only, the
  // app's message (last-words.ts), which it carries where Stop has the answer. Its details are dropped here.
  z.object({ hook_event_name: z.literal('StopFailure'), ...common, error: extra(text(100)), last_assistant_message: extra(z.string()) }),
  // The turn was stopped: by the user, another session or the system. No Stop follows.
  z.object({ hook_event_name: z.literal('Interrupt'), ...common, source: extra(text(50)) }),
  // The agent's own check (auto mode) turned a tool call down. Which tool is kept; its input only in memory, to
  // recognise the same call when it runs after all. The reason is dropped here.
  z.object({ hook_event_name: z.literal('PermissionDenied'), ...common, tool_name: toolName, tool_input: extra(toolInput) }),
  z.object({
    hook_event_name: z.literal('PermissionRequest'),
    ...common,
    tool_name: toolName,
    tool_input: toolInput.default({}),
    mcp_server: z.object({ name: text(500).optional() }).optional(),
  }),
  z.object({ hook_event_name: z.literal('PostToolUse'), ...common, tool_name: toolName, tool_input: toolInput.optional() }),
  z.object({
    hook_event_name: z.literal('PostToolUseFailure'),
    ...common,
    tool_name: toolName,
    tool_input: toolInput.optional(),
  }),
  z.object({ hook_event_name: z.literal('Notification'), ...common, notification_type: text(100).optional() }),
  // An MCP server asks the user something during its tool call. Only who asks is kept, not what.
  z.object({ hook_event_name: z.literal('Elicitation'), ...common, mcp_server_name: text(500).optional(), mode: text(50).optional() }),
  // The session's context is compacted, by hand or by itself. What it was told to keep and the summary, which
  // holds the whole session, are dropped here.
  z.object({ hook_event_name: z.literal('PreCompact'), ...common, trigger: extra(text(50)) }),
  z.object({ hook_event_name: z.literal('PostCompact'), ...common, trigger: extra(text(50)) }),
  z.object({ hook_event_name: z.literal('SubagentStart'), ...common }),
  z.object({ hook_event_name: z.literal('SubagentStop'), ...common }),
  z.object({ hook_event_name: z.literal('SessionEnd'), ...common, reason: text(100).optional() }),
]);

/** Any other event still tells which session is alive. */
const otherEvent = z.object({ hook_event_name: z.string().min(1).max(100), ...common });

export type KnownEvent = z.infer<typeof knownEvent>;
export type OtherEvent = z.infer<typeof otherEvent> & { other: true };
export type HookEvent = KnownEvent | OtherEvent;
export type PermissionRequestEvent = Extract<KnownEvent, { hook_event_name: 'PermissionRequest' }>;

const KNOWN_EVENTS: ReadonlySet<string> = new Set(knownEvent.options.map((option) => option.shape.hook_event_name.value));

export type ParseResult = { ok: true; event: HookEvent } | { ok: false; error: string };

export function parseHookInput(body: unknown): ParseResult {
  const name = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).hook_event_name : undefined;
  if (typeof name === 'string' && KNOWN_EVENTS.has(name)) {
    const parsed = knownEvent.safeParse(body);
    return parsed.success ? { ok: true, event: parsed.data } : { ok: false, error: z.prettifyError(parsed.error) };
  }
  const parsed = otherEvent.safeParse(body);
  return parsed.success
    ? { ok: true, event: { ...parsed.data, other: true } }
    : { ok: false, error: z.prettifyError(parsed.error) };
}

export function isOther(event: HookEvent): event is OtherEvent {
  return 'other' in event;
}
