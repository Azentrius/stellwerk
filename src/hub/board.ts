// The status model: sessions, their status, and the permission requests on the display. Pure and
// synchronous; the hub feeds it hook events, decisions and the time, and releases held requests.
//
// SPDX-License-Identifier: Apache-2.0

import type {
  ContextUsage,
  Failure,
  PermissionOutcome,
  PermissionView,
  Provider,
  QuestionView,
  SessionMode,
  SessionStatus,
  SessionView,
  StoppedBy,
  WaitingFor,
} from '../shared/protocol.js';
import { isOther, type HookEvent, type PermissionRequestEvent } from './hook-input.ts';
import { lastWords } from './last-words.ts';
import { APP_SESSION, sessionLink, T3_ID, type SessionPlace, type T3Code } from './links.ts';
import { QUESTION_TOOL, sameAnswers } from './questions.ts';
import { STEPS_TOOL, stepsAfter, type Steps } from './steps.ts';

/** Ended sessions disappear after this time. */
export const ENDED_VISIBLE_MS = 10 * 60_000;
/** A settled request stays on the display this long, with its outcome. */
export const SETTLED_VISIBLE_MS = 6_000;
/** Sessions without any event for this long are forgotten; their next event brings them back. */
export const IDLE_FORGET_MS = 12 * 60 * 60_000;
/** A compaction takes a minute or two; after this one whose end nobody reported is taken to be over. */
export const COMPACTING_MAX_MS = 5 * 60_000;
/**
 * Cursor reports the beginning and the end of a turn and nothing between, and not that it was closed: at work for
 * this long without a word, what such a session does is not known any more.
 */
export const SILENT_MAX_MS = 60 * 60_000;
export const MAX_SESSIONS = 100;
/** Per session, so many requests allowed on the display are remembered until their tool reports. */
const MAX_ALLOWED_KEPT = 50;
/** And no longer than this: by then its tool reported, or never will. */
const ALLOWED_KEPT_MS = 10 * 60_000;
/** Per session, so many questions are remembered as open. */
const MAX_ASKED = 50;

/**
 * A context window as the agent names it: the desktop app's own figure (from its usage tool), which is what
 * it counts with, or the model's from the hooks. The app's holds until the session changes its model.
 */
export interface ContextWindow {
  size: number;
  source: 'app' | 'hook';
  model: string | null;
}

/** A session as the hub remembers it over a restart (sessions.json): what the display shows of it, no more. */
export interface SavedSession {
  id: string;
  provider: Provider;
  cwd: string;
  title: string | null;
  /** As the agent's app names it ('' for none); null: the last part of cwd. */
  project: string | null;
  context: ContextUsage | null;
  /** The context window its agent named, and for which model. */
  window?: ContextWindow | null;
  /** The Claude desktop app's own id of the session (`local_…`), when its hooks sent it. */
  appSession?: string | null;
  /** It runs in T3 Code, and its thread there, when its hooks named it. */
  inT3?: boolean;
  t3Thread?: string | null;
  /** When the hub first saw it. */
  startedAt?: number | null;
  lastActivity: number;
}

/** Notifications that mean the session waits for the user, and for what. */
const WAITING_NOTIFICATIONS: Readonly<Record<string, WaitingFor>> = {
  agent_needs_input: 'input',
  elicitation_dialog: 'input',
  permission_prompt: 'permission',
  // The limit was reset while the computer slept: the session goes on only after a key in the app.
  quota_auto_resume_stale: 'input',
};

/** The notification that a session is idle: it is done, and waits for nobody. */
const IDLE_NOTIFICATION = 'idle_prompt';

/** The notification that a session goes on by itself, now that the limit it stopped at was reset. */
const RESUMED_NOTIFICATION = 'quota_auto_resume_fired';

/** Claude Code's kinds of error (StopFailure) by what they mean for the user; any other is 'other'. */
const FAILURES: Readonly<Record<string, Failure>> = {
  rate_limit: 'limit',
  server_error: 'provider',
  authentication_failed: 'sign-in',
  oauth_org_not_allowed: 'sign-in',
  account_on_hold: 'sign-in',
  cloud_credential_error: 'sign-in',
  billing_error: 'billing',
  model_not_found: 'model',
  max_output_tokens: 'too-long',
};

/** Whether a notification type changes what the display shows; the others the hub only notes. */
export function showsNotification(type: string): boolean {
  return type === IDLE_NOTIFICATION || type === RESUMED_NOTIFICATION || Object.hasOwn(WAITING_NOTIFICATIONS, type);
}

/**
 * Tools the user answers in the app, and what the session then waits for. They arrive as PermissionRequest,
 * but a bare allow does not answer them: Claude Code wants the answers, or the plan, back as `updatedInput`
 * and otherwise goes on waiting. So they get no card. Questions come a second time through a hook of their own,
 * which holds them for the display (addPermission with `questions`).
 */
export const ANSWERED_IN_APP: Readonly<Record<string, 'question' | 'plan'>> = { AskUserQuestion: 'question', ExitPlanMode: 'plan' };

/**
 * Tools that ask the user something and return at once (Codex' question card): after their PostToolUse
 * the session waits for the answer, which comes as the next prompt.
 */
export const ASYNC_QUESTION_TOOLS: ReadonlySet<string> = new Set(['request_user_input_async']);

/**
 * The desktop app's box at the end of a turn: a recap, often a question (`ask`) with answers to tap, and
 * whether the session is `blocked` on the user. It ends the turn, so a Stop follows; with a question the
 * session then waits for the user instead of being done.
 */
export const WRAP_UP_TOOL = 'mcp__ccd_turn__wrap_up';
/**
 * Up to so many tools after a blocked action, a turn that ends has stopped at it: the agent only looked something up or
 * took a note. In eight real cases it was none to three when the agent gave up, and eight or more when it found another way.
 */
const AT_A_BLOCK_TOOLS = 3;
/** A question longer than this is cut; the display shows it in one line anyway. */
export const MAX_QUESTION = 300;

const MODES: ReadonlySet<string> = new Set<SessionMode>(['default', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions']);
const STOPPERS: ReadonlySet<string> = new Set<StoppedBy>(['user', 'session', 'system']);
/** What a background task's state says while it goes on; anything else has ended or is not known. */
const RUNNING: ReadonlySet<string> = new Set(['running', 'pending']);
/** An effort level is one short word. */
const EFFORT = /^[a-z]{1,20}$/i;

const STATUS_ORDER: Record<SessionStatus, number> = { permission: 0, waiting: 1, working: 2, done: 3, unknown: 4, ended: 5 };

/** The status a session has apart from open requests. */
type BaseStatus = Exclude<SessionStatus, 'permission'>;

interface Session {
  id: string;
  provider: Provider;
  cwd: string;
  title: string | null;
  /** The project as the agent's app names it (Codex); '' for none; null: the last part of cwd. */
  project: string | null;
  base: BaseStatus;
  /** Since when base is what it is; a new prompt and the end of a turn count anew. */
  since: number;
  /** When its last turn came to its own end or to an error; null while it works, when it was stopped or waits for something. */
  finishedAt: number | null;
  /** The last words of its last turn, or of its error (last-words.ts), until the next one. In memory only: never in snapshot(). */
  lastWords: string | null;
  /** What the agent said in an event of its own, until its turn ends (Cursor). In memory only. */
  answer: string | null;
  /** While base is 'waiting': what for, and since when. */
  waitingFor: WaitingFor | null;
  waitingSince: number | null;
  /** While waiting for an answer: the question, if known. */
  question: string | null;
  /** The end-of-turn box asked something; the Stop that follows makes the session wait. */
  wrapUp: { reason: 'question' | 'input'; question: string | null } | null;
  /**
   * A question the main agent asked without waiting for it (Codex' request_user_input_async). It stays
   * open past the end of the turn and past further tool events, until the answer (the next prompt) or the
   * end of the session; while open, the session waits for it.
   */
  openQuestion: { question: string | null; since: number } | null;
  /**
   * Requests of subagents that went to the app's own card (handed over, or the hold time ran out), by
   * request id. Kept apart from the main agent's status: they show only while the main agent waits for
   * nothing else (its question or input comes first), and end with the run of their own tool, the
   * subagent's stop, the end of the turn or a new prompt. `order` is the request's place in the order of
   * arrival (Permission.order), `since` when it went to the app.
   */
  subagentAppRequests: Map<string, { agentId: string; tool: string; inputKey: string; order: number; since: number }>;
  /**
   * Requests allowed on the display whose tool has not reported yet, oldest first. Its PostToolUse belongs to
   * them, not to a second request with the same input that is still open.
   */
  allowedHere: Array<{ agentId: string | null; tool: string; inputKey: string; order: number; at: number }>;
  /** Questions (AskUserQuestion) without an answer so far, wherever they stand, in the order they were asked. */
  asked: AskedQuestion[];
  /** How full the context is, from the transcript; null until read. */
  context: ContextUsage | null;
  /** The window that applies, as the agent named it; null: only assumed from the model (context.ts). */
  window: ContextWindow | null;
  /** The user configured the window of its model; then `window` does not count. */
  windowConfigured: boolean;
  /** How the main agent runs, from its own events; a subagent may run with another model. */
  model: string | null;
  effort: string | null;
  mode: SessionMode | null;
  /** Codex' reviewer decides on requests ("approve for me"), from its transcript. */
  autoReview: boolean;
  /** Tasks still running in the background at the end of the last turn. */
  background: number;
  /** Who stopped the last turn; null when it was not stopped. */
  stopped: StoppedBy | null;
  /** Why the last turn ended at an error; null when it did not. */
  failed: Failure | null;
  /** The main agent's tool that its own check turned down last. */
  denied: { name: string; at: number } | null;
  /**
   * What it was turned down with, and how many tools the main agent ran since; null when none was in this turn, or
   * when that is over (countSinceBlock).
   */
  blocked: { inputKey: string | null; tools: number } | null;
  /**
   * The steps the main agent keeps in the desktop app (steps.ts). A list outlasts the turn, as an agent woken by a
   * background task goes on with it; it is `current` again once the agent touched it in the new turn. In memory
   * only: never in snapshot().
   */
  steps: { list: Steps; current: boolean } | null;
  /** Since when its context is being compacted: until PostCompact or anything else the main agent reports. */
  compacting: number | null;
  /** The last compaction that came to its end. */
  compacted: { at: number; manual: boolean } | null;
  /** Subagents seen starting (by agent_id) and not yet stopped. */
  subagents: Set<string>;
  /** The tool that ran last (PostToolUse or its failure, of any agent of the session). */
  lastTool: { name: string; at: number } | null;
  /** Runs in Codex' command line (from its transcript); its own cards show in the terminal. */
  terminal: boolean;
  /** The Claude desktop app's own id of the session (`local_…`), from a header of its hooks; null: none sent. */
  appSession: string | null;
  /** Runs in T3 Code: its hooks named the thread (Claude), or its transcript says so (Codex). */
  inT3: boolean;
  /** Its thread in T3 Code; null: not named. */
  t3Thread: string | null;
  /** When the hub first saw it; null for one remembered without it. */
  startedAt: number | null;
  lastActivity: number;
  endedAt: number | null;
}

/**
 * A question of an agent, open until its tool ran, the turn ended or a new prompt came. Each comes over two
 * hooks, in either order: the one for every event (`seen`) and its own (`held`), so it is open as often as the
 * larger of the two says. Where the display has it, it waits there; otherwise in the app.
 */
interface AskedQuestion {
  agentId: string | null;
  /** What was asked, to compare; null when the event did not say. */
  key: string | null;
  question: string | null;
  since: number;
  seen: number;
  held: number;
  /**
   * Nobody knows whether it still stands: an answer sent was not confirmed, or Claude Code hung up. Until the
   * main agent's next tool it is taken to; asked again, it counts from the start.
   */
  unsure: boolean;
}

/** Any status but waiting; whatever the session waited for is over, and how its last turn ended. */
function setStatus(session: Session, base: Exclude<BaseStatus, 'waiting'>, now: number): void {
  if (session.base !== base) session.since = now;
  session.base = base;
  session.finishedAt = null;
  session.lastWords = null;
  session.background = 0;
  session.stopped = null;
  session.failed = null;
  session.waitingFor = null;
  session.waitingSince = null;
  session.question = null;
}

/**
 * The main agent ran a tool after one was blocked: the same call ran after all, somebody answered a question
 * meanwhile, or the agent goes on without it. The app's box at the end of a turn is part of that end.
 */
function countSinceBlock(session: Session, tool: string, input: Record<string, unknown> | undefined, ran: boolean): void {
  const { blocked } = session;
  if (!blocked || tool === WRAP_UP_TOOL) return;
  const same = ran && blocked.inputKey !== null && tool === session.denied?.name && input !== undefined && canonicalJson(input) === blocked.inputKey;
  const answered = ran && tool === QUESTION_TOOL;
  session.blocked = same || answered || blocked.tools >= AT_A_BLOCK_TOOLS ? null : { ...blocked, tools: blocked.tools + 1 };
}

/**
 * A session compacted by hand is between two turns, so nothing is at work. And whoever does it is at the
 * session, so its last turn is not newly done any more.
 */
function betweenTurns(session: Session, now: number): void {
  if (session.base === 'working') setStatus(session, 'done', now);
  session.finishedAt = null;
}

/** The session waits for the user. */
function waitFor(session: Session, reason: WaitingFor, now: number, question: string | null = null): void {
  if (session.base !== 'waiting' || session.waitingFor !== reason) session.waitingSince = now;
  session.base = 'waiting';
  session.stopped = null;
  session.failed = null;
  session.finishedAt = null;
  session.waitingFor = reason;
  session.question = reason === 'question' ? question : null;
}

/** A question as text for the display: trimmed, cut to MAX_QUESTION, null when there is none. */
function questionText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/g, ' ');
  if (text === '') return null;
  return text.length > MAX_QUESTION ? `${text.slice(0, MAX_QUESTION)}…` : text;
}

/** The first question of a question tool's input: `questions[0]`, its `question` or its `title`. */
function firstQuestion(input: Record<string, unknown> | undefined): string | null {
  const questions = input?.questions;
  const first: unknown = Array.isArray(questions) ? questions[0] : undefined;
  if (typeof first !== 'object' || first === null) return null;
  const q = first as Record<string, unknown>;
  return questionText(q.question) ?? questionText(q.title);
}

/** What a question tool asks, comparable: PostToolUse adds the answers, so only the questions count. */
function questionsKey(input: Record<string, unknown> | undefined): string | null {
  return Array.isArray(input?.questions) ? canonicalJson(input.questions) : null;
}

/** What the end-of-turn box waits for: an answer to its question, some input, or nothing. */
function wrapUpOf(input: Record<string, unknown> | undefined): Session['wrapUp'] {
  const question = questionText(input?.ask);
  if (question !== null) return { reason: 'question', question };
  return input?.blocked === true ? { reason: 'input', question: null } : null;
}

export interface Permission {
  id: string;
  sessionId: string;
  /** The subagent that asks, null for the main agent. */
  agentId: string | null;
  tool: string;
  input: Record<string, unknown>;
  /** The input in a canonical form, to recognise it in PostToolUse. */
  inputKey: string;
  /** Counts up with every request, so the older of two is known even when they arrived in the same ms. */
  order: number;
  mcpServer: string | null;
  /** What the agent asks, when it asks something instead of a permission (questions.ts). */
  questions: QuestionView[] | null;
  /** The answer sent from a display: the numbers picked, and the words Claude Code got. */
  choices: number[][] | null;
  answers: Record<string, string> | null;
  receivedAt: number;
  holdUntil: number;
  outcome: PermissionOutcome | null;
  resolvedAt: number | null;
}

/** A request the board settled on its own; the hub releases the held request and writes the audit log. */
export interface Settlement {
  permission: Permission;
  outcome: PermissionOutcome;
}

export class Board {
  readonly sessions = new Map<string, Session>();
  readonly permissions = new Map<string, Permission>();
  /** Projects found before their session appeared (a request as its first event); taken when it does. */
  private readonly projectsAhead = new Map<string, string>();
  private requestsReceived = 0;
  lastEventAt: number | null = null;
  /** What it takes to open a thread of T3 Code; null: not set up. */
  private readonly t3Code: T3Code | null;

  constructor(t3Code: T3Code | null = null) {
    this.t3Code = t3Code;
  }

  /** Applies a hook event other than PermissionRequest. Returns the open requests it settles. */
  apply(event: HookEvent, now: number, provider: Provider = 'claude'): Settlement[] {
    const session = this.touch(event, now, provider);
    if (isOther(event)) return [];
    const agentId = event.agent_id ?? null;
    // A subagent's request at the app's card is over when the subagent stops, at the end of the turn or a
    // new prompt; or when its own tool ran or failed (matched together with the held requests, below).
    const name = event.hook_event_name;
    // An error ends the main agent's turn; that of a subagent is the main agent's to deal with.
    const failed = name === 'StopFailure' && agentId === null;
    if (name === 'UserPromptSubmit' || name === 'Stop' || failed || name === 'Interrupt' || name === 'SessionEnd') {
      session.subagentAppRequests.clear();
      session.allowedHere = session.allowedHere.filter((r) => r.agentId !== null && name !== 'SessionEnd');
      if (agentId === null) {
        session.asked = [];
        if (session.steps) session.steps = { ...session.steps, current: false };
      }
    } else if (agentId !== null && name === 'SubagentStop') {
      session.allowedHere = session.allowedHere.filter((r) => r.agentId !== agentId);
      session.asked = session.asked.filter((q) => q.agentId !== agentId);
      for (const [id, request] of session.subagentAppRequests) if (request.agentId === agentId) session.subagentAppRequests.delete(id);
    }

    switch (event.hook_event_name) {
      case 'UserPromptSubmit':
        // A new prompt: whatever the main agent asked before was answered in the app.
        setStatus(session, 'working', now);
        session.since = now;
        session.wrapUp = null;
        session.blocked = null;
        session.openQuestion = null;
        session.answer = null;
        return this.settleWhere((p) => p.sessionId === session.id && p.agentId === null, 'decided-in-app', now);

      case 'Stop': {
        // A turn that ended with a question in the app's box waits for the answer, one that ended at a blocked action
        // for somebody to look at it; otherwise it is done. What still runs in the background may bring it back to
        // work, so with that a blocked action is not the end yet.
        const wrapUp = session.wrapUp;
        session.wrapUp = null;
        const runs = (event.background_tasks ?? []).filter((task) => RUNNING.has(task.status ?? '')).length;
        const blocked = session.blocked !== null && runs === 0;
        if (runs === 0) session.blocked = null;
        if (wrapUp) waitFor(session, wrapUp.reason, now, wrapUp.question);
        else if (blocked) waitFor(session, 'blocked', now);
        else {
          setStatus(session, 'done', now);
          session.since = now;
          session.finishedAt = now;
        }
        session.lastWords = lastWords(event.last_assistant_message ?? session.answer ?? undefined);
        session.answer = null;
        session.background = runs;
        return this.settleWhere((p) => p.sessionId === session.id && p.agentId === null, 'decided-in-app', now);
      }

      case 'StopFailure':
        // The turn ended at an error: it is over but not done, until the next one. Being idle after it changes
        // nothing (below). What was asked meanwhile, nobody waits for any more.
        if (!failed) return [];
        session.wrapUp = null;
        session.blocked = null;
        setStatus(session, 'done', now);
        session.since = now;
        session.finishedAt = now;
        session.failed = Object.hasOwn(FAILURES, event.error ?? '') ? FAILURES[event.error!]! : 'other';
        session.lastWords = lastWords(event.last_assistant_message);
        return this.settleWhere((p) => p.sessionId === session.id && p.agentId === null, 'aborted', now);

      case 'Interrupt': {
        // The turn was stopped, also in the middle of a tool: neither PostToolUse nor Stop follows.
        if (agentId !== null) return [];
        const by = event.source ?? '';
        session.wrapUp = null;
        session.blocked = null;
        setStatus(session, 'done', now);
        session.stopped = STOPPERS.has(by) ? (by as StoppedBy) : 'unknown';
        return this.settleWhere((p) => p.sessionId === session.id && p.agentId === null, 'decided-in-app', now);
      }

      case 'PermissionDenied':
        // Nobody was asked: the agent's own check decided. The turn goes on; whether the agent stops at it, its end
        // shows. A subagent's is the main agent's to deal with.
        if (agentId !== null) return [];
        session.denied = { name: event.tool_name, at: now };
        session.blocked = { inputKey: event.tool_input ? canonicalJson(event.tool_input) : null, tools: 0 };
        return [];

      case 'PostToolUse':
      case 'PostToolUseFailure': {
        // The tool ran, so a matching open request was allowed in the app (and a question answered). Only
        // the main agent's tools say what the session does: a subagent working on leaves a question of the
        // main agent open.
        if (agentId === null) {
          setStatus(session, 'working', now);
          countSinceBlock(session, event.tool_name, event.tool_input, event.hook_event_name === 'PostToolUse');
        }
        session.lastTool = { name: event.tool_name, at: now };
        if (event.hook_event_name === 'PostToolUse' && event.tool_name === WRAP_UP_TOOL && agentId === null) {
          session.wrapUp = wrapUpOf(event.tool_input);
        }
        if (event.hook_event_name === 'PostToolUse' && event.tool_name === STEPS_TOOL && agentId === null) {
          const list = stepsAfter(session.steps?.list ?? null, event.tool_input);
          session.steps = list && { list, current: true };
        }
        if (event.hook_event_name === 'PostToolUse' && ASYNC_QUESTION_TOOLS.has(event.tool_name) && agentId === null) {
          session.openQuestion = { question: firstQuestion(event.tool_input), since: now };
        }
        if (event.tool_name === QUESTION_TOOL) return this.endQuestion(session, agentId, event.tool_input, event.hook_event_name === 'PostToolUseFailure', now);
        // The main agent went on, so what nobody was sure of is over.
        if (agentId === null) session.asked = session.asked.filter((q) => q.agentId !== null || !q.unsure);
        return this.endToolRequest(session, agentId, event.tool_name, event.tool_input, now);
      }

      case 'Notification': {
        const type = event.notification_type ?? '';
        // permission_prompt comes a few seconds after every request; while the display holds it, nothing changes.
        if (type === 'permission_prompt' && this.pendingOf(session.id).length > 0) return [];
        // It comes after a question and a plan as well, and says less than what is known.
        if (type === 'permission_prompt' && (session.asked.length > 0 || (session.base === 'waiting' && (session.waitingFor === 'question' || session.waitingFor === 'plan')))) return [];
        if (type === IDLE_NOTIFICATION) {
          // Nothing but the next prompt is missing: the turn is over, also when its end did not come through.
          if (session.base === 'working' && this.pendingOf(session.id).length === 0) {
            setStatus(session, 'done', now);
            session.finishedAt = now;
          }
          return [];
        }
        if (type === RESUMED_NOTIFICATION) {
          if (session.failed !== null) setStatus(session, 'working', now);
          return [];
        }
        const reason = WAITING_NOTIFICATIONS[type];
        if (reason) waitFor(session, reason, now);
        return [];
      }

      case 'PreCompact':
        if (agentId !== null) return [];
        if (event.trigger === 'manual') betweenTurns(session, now);
        session.compacting = now;
        return [];

      case 'PostCompact':
        if (agentId !== null) return [];
        if (event.trigger === 'manual') betweenTurns(session, now);
        session.compacted = { at: now, manual: event.trigger === 'manual' };
        // What was in use is not any more; the next answer says what is.
        session.context = null;
        return [];

      case 'SubagentStart':
        // Counted only: the main agent's status stays as it is (a question it asked stays open).
        if (agentId) session.subagents.add(agentId);
        return [];

      case 'SubagentStop':
        // Only pairs count: the app also reports stops of internal helpers that never started as subagents.
        if (!agentId || !session.subagents.delete(agentId)) return [];
        return this.settleWhere((p) => p.sessionId === session.id && p.agentId === agentId, 'decided-in-app', now);

      case 'SessionEnd':
        setStatus(session, 'ended', now);
        session.endedAt = now;
        session.subagents.clear();
        session.wrapUp = null;
        session.openQuestion = null;
        session.steps = null;
        return this.settleWhere((p) => p.sessionId === session.id, 'aborted', now);

      default:
        return [];
    }
  }

  /** Puts a permission request on the display, or with `questions` what the agent asks. */
  addPermission(
    id: string,
    event: PermissionRequestEvent,
    now: number,
    holdMs: number,
    provider: Provider = 'claude',
    questions: QuestionView[] | null = null,
  ): Permission {
    const session = this.touch(event, now, provider);
    // The main agent asking for a permission means working; while the card is open the status shows
    // 'permission'. A subagent's request leaves the main agent's status (a question it asked) as it is.
    if (questions) this.note(session, event, 'held', now);
    if (session.base !== 'ended' && (event.agent_id ?? null) === null) setStatus(session, 'working', now);
    const permission: Permission = {
      id,
      sessionId: session.id,
      agentId: event.agent_id ?? null,
      tool: event.tool_name,
      input: event.tool_input,
      inputKey: questions ? questionsKey(event.tool_input)! : canonicalJson(event.tool_input),
      order: ++this.requestsReceived,
      mcpServer: event.mcp_server?.name ?? null,
      questions,
      choices: null,
      answers: null,
      receivedAt: now,
      holdUntil: now + holdMs,
      outcome: null,
      resolvedAt: null,
    };
    this.permissions.set(id, permission);
    return permission;
  }

  /** The answer picked on a display, on its way to Claude Code. False unless it is an open question. */
  answer(id: string, choices: number[][], answers: Record<string, string>, now: number): boolean {
    const permission = this.permissions.get(id);
    if (!permission?.questions || !this.settle(id, 'answer-sent', now)) return false;
    permission.choices = choices;
    permission.answers = answers;
    return true;
  }

  /**
   * Claude Code has not said that the answer arrived. False when it has, or the card is gone. The question may
   * still stand in the app then, where the session goes on waiting for it (openInApp).
   */
  unconfirmed(id: string, now: number): boolean {
    const permission = this.permissions.get(id);
    if (permission?.outcome !== 'answer-sent') return false;
    permission.outcome = 'answer-unconfirmed';
    permission.resolvedAt = now;
    this.doubt(permission);
    return true;
  }

  /** Claude Code hung up on a question, unanswered as far as anybody knows. False unless it was open. */
  hungUp(id: string, now: number): boolean {
    if (!this.settle(id, 'handed-to-app', now)) return false;
    this.doubt(this.permissions.get(id)!);
    return true;
  }

  private doubt(permission: Permission): void {
    const asked = this.sessions.get(permission.sessionId)?.asked.find((q) => q.agentId === permission.agentId && q.key === permission.inputKey);
    if (asked) asked.unsure = true;
  }

  /** A question or a plan (see ANSWERED_IN_APP): no card, the session waits for the answer in the app. */
  askUser(event: PermissionRequestEvent, now: number, provider: Provider = 'claude'): void {
    const session = this.touch(event, now, provider);
    if (event.tool_name !== QUESTION_TOOL) return waitFor(session, ANSWERED_IN_APP[event.tool_name] ?? 'question', now, firstQuestion(event.tool_input));
    // Whatever the main agent waited for before is over; what a subagent asks leaves its status as it is.
    if (session.base !== 'ended' && (event.agent_id ?? null) === null) setStatus(session, 'working', now);
    this.note(session, event, 'seen', now);
  }

  /** Whether the same question came over its own hook before and is still open: two of them cannot be told apart. */
  asksAgain(event: PermissionRequestEvent): boolean {
    return (this.sessions.get(event.session_id)?.asked ?? []).some((q) => q.agentId === (event.agent_id ?? null) && q.key === questionsKey(event.tool_input) && q.held > 0 && !q.unsure);
  }

  private note(session: Session, event: PermissionRequestEvent, how: 'seen' | 'held', now: number): void {
    const agentId = event.agent_id ?? null;
    const key = questionsKey(event.tool_input);
    let asked = session.asked.find((q) => q.agentId === agentId && q.key === key);
    if (asked?.unsure) {
      session.asked = session.asked.filter((q) => q !== asked);
      asked = undefined;
    }
    if (!asked) {
      asked = { agentId, key, question: firstQuestion(event.tool_input), since: now, seen: 0, held: 0, unsure: false };
      session.asked = [...session.asked, asked].slice(-MAX_ASKED);
    }
    asked[how]++;
  }

  /** One of them was answered, or is gone. */
  private over(session: Session, asked: AskedQuestion): void {
    asked.seen = Math.max(0, asked.seen - 1);
    asked.held = Math.max(0, asked.held - 1);
    asked.unsure = false;
    if (asked.seen + asked.held === 0) session.asked = session.asked.filter((q) => q !== asked);
  }

  /** Whether a question waits in the app: not on the display, and no answer on its way from there. */
  private openInApp(session: Session, asked: AskedQuestion): boolean {
    let here = 0;
    for (const p of this.permissions.values()) {
      if (p.sessionId === session.id && p.questions && p.agentId === asked.agentId && p.inputKey === asked.key && (p.outcome === null || p.outcome === 'answer-sent')) here++;
    }
    return Math.max(asked.seen, asked.held) > here;
  }

  /** What the session waits for in the app; first the question asked longest ago. Null when nothing. */
  private waitingInApp(session: Session): ReturnType<typeof waitingOf> {
    if (session.base === 'ended') return null;
    const asked = session.asked.find((q) => this.openInApp(session, q));
    const waiting = !session.openQuestion && asked ? { reason: 'question' as const, since: asked.since, question: asked.question } : waitingOf(session);
    // Next to a card of the main agent, the input a notification asks for may well mean that card.
    const cards = this.pendingOf(session.id);
    if (waiting?.reason === 'input' && cards.some((p) => p.agentId === null)) return null;
    return waiting;
  }

  /** A name from elsewhere than the session's events (a transcript, Codex' session index); true when it changed. */
  setTitle(sessionId: string, title: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.title === title) return false;
    session.title = title;
    return true;
  }

  /** The project as the agent's app names it ('' for none) instead of the folder; true when it changed. */
  setProject(sessionId: string, project: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) {
      // Kept for the session's first event; bounded like the sessions.
      this.projectsAhead.delete(sessionId);
      this.projectsAhead.set(sessionId, project);
      if (this.projectsAhead.size > MAX_SESSIONS) this.projectsAhead.delete(this.projectsAhead.keys().next().value!);
      return false;
    }
    if (session.project === project) return false;
    session.project = project;
    return true;
  }

  /** What it takes to open a session in its app (links.ts); null for a session the board does not know. */
  session(sessionId: string): SessionPlace | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    const { id, provider, terminal, appSession, inT3, t3Thread } = session;
    return { id, provider, terminal, appSession, inT3, t3Thread };
  }

  /**
   * The Claude desktop app's own id of the session, which its hooks send along (`local_…`); anything else is
   * left out. True when it changed. A session that went on in the app is no longer in T3 Code.
   */
  setAppSession(sessionId: string, appSession: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.provider !== 'claude' || !APP_SESSION.test(appSession) || (session.appSession === appSession && !session.inT3)) return false;
    session.appSession = appSession;
    session.inT3 = false;
    session.t3Thread = null;
    return true;
  }

  /**
   * T3 Code's own id of the thread a Claude session belongs to, which its hooks send along (a UUID); anything else
   * is left out. True when it changed.
   */
  setT3Thread(sessionId: string, thread: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.provider !== 'claude' || !T3_ID.test(thread) || session.t3Thread === thread) return false;
    session.appSession = null;
    session.inT3 = true;
    session.t3Thread = thread;
    return true;
  }

  /** The Codex session runs in T3 Code, which does not tell its hooks the thread; true when that is new. */
  setInT3(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.inT3) return false;
    session.inT3 = true;
    return true;
  }

  /** What the agent said last, for the end of its turn: of Cursor's answers only the last one before it counts. */
  setAnswer(sessionId: string, text: string): void {
    const session = this.sessions.get(sessionId);
    if (session) session.answer = text;
  }

  /** The session runs in Codex' command line; true when that is new. */
  setTerminal(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.terminal) return false;
    session.terminal = true;
    return true;
  }

  /**
   * How full a session's context is now. The window in `usage` is assumed from the model, unless the user
   * configured it; one the agent named itself goes before an assumed one. Returns false for a session the
   * board does not know (any more).
   */
  setContext(sessionId: string, usage: ContextUsage, configured = false): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.context = { used: usage.used, size: usage.size, ...(usage.model ? { model: usage.model } : {}) };
    session.windowConfigured = configured;
    fitWindow(session);
    return true;
  }

  /** Compacted since its last answer: how full the context is, only the next one tells. True when that is new. */
  forgetContext(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session?.context) return false;
    session.context = null;
    return true;
  }

  /** The window the desktop app counts with for this session; true when it changed. */
  setAppWindow(sessionId: string, size: number): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || (session.window?.source === 'app' && session.window.size === size && session.window.model === session.model)) return false;
    session.window = { size, source: 'app', model: session.model };
    fitWindow(session);
    return true;
  }

  /** Whether Codex' reviewer decides on the session's requests; true when that changed. */
  setAutoReview(sessionId: string, on: boolean): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.autoReview === on) return false;
    session.autoReview = on;
    return true;
  }

  /** Notes an event without changing the status; a session known only from the last run is at work again. */
  touch(event: HookEvent, now: number, provider: Provider = 'claude'): Session {
    this.lastEventAt = now;
    let session = this.sessions.get(event.session_id);
    if (!session) {
      this.makeRoom();
      session = newSession(event.session_id, provider, event.cwd ?? '', now);
      session.project = this.projectsAhead.get(event.session_id) ?? null;
      this.sessions.set(session.id, session);
      this.projectsAhead.delete(session.id);
    }
    if (event.cwd) session.cwd = event.cwd;
    if (event.session_title) session.title = event.session_title;
    if ((event.agent_id ?? null) === null) {
      noteRun(session, event);
      // Whatever the main agent reports, a compaction before it is over, also one that was called off.
      session.compacting = null;
    }
    session.lastActivity = now;
    if (session.base === 'ended' && event.hook_event_name !== 'SessionEnd') {
      // Resumed after its end.
      setStatus(session, 'done', now);
      session.endedAt = null;
    }
    // Shown since a restart of the hub without knowing what it does: an event says it runs, and what it
    // says beyond that follows.
    if (session.base === 'unknown') setStatus(session, 'working', now);
    return session;
  }

  /**
   * The sessions the last run of the hub showed, after a restart: until its next event, what a session
   * does is unknown. Only those active within IDLE_FORGET_MS, as the running hub keeps them; never with a
   * request, since the held ones ended with the last run. Returns how many it took.
   */
  restore(saved: SavedSession[], now: number): number {
    let restored = 0;
    for (const s of saved) {
      if (this.sessions.size >= MAX_SESSIONS) break;
      if (this.sessions.has(s.id) || s.lastActivity > now || now - s.lastActivity >= IDLE_FORGET_MS) continue;
      const session = newSession(s.id, s.provider, s.cwd, s.lastActivity);
      session.base = 'unknown';
      session.title = s.title;
      session.project = s.project;
      session.context = s.context;
      session.window = s.window ?? null;
      session.appSession = s.appSession != null && APP_SESSION.test(s.appSession) ? s.appSession : null;
      session.inT3 = s.inT3 ?? false;
      session.t3Thread = session.inT3 && s.t3Thread != null && T3_ID.test(s.t3Thread) ? s.t3Thread : null;
      session.startedAt = s.startedAt ?? null;
      this.sessions.set(session.id, session);
      restored++;
    }
    return restored;
  }

  /** What restore() needs of the sessions shown, for the next run: no question, no last words, no request. */
  snapshot(): SavedSession[] {
    return [...this.sessions.values()]
      .filter((s) => s.base !== 'ended')
      .map((s) => ({
        id: s.id,
        provider: s.provider,
        cwd: s.cwd,
        title: s.title,
        project: s.project,
        context: s.context,
        window: s.window,
        appSession: s.appSession,
        inT3: s.inT3,
        t3Thread: s.t3Thread,
        startedAt: s.startedAt,
        lastActivity: s.lastActivity,
      }));
  }

  /**
   * Settles an open request from outside: a decision on the display, the end of the hold time, or Claude
   * Code closing the request because it was answered in the app. Returns false if it is unknown or
   * already settled.
   */
  settle(id: string, outcome: PermissionOutcome, now: number): boolean {
    const permission = this.permissions.get(id);
    if (!permission || permission.outcome !== null) return false;
    permission.outcome = outcome;
    permission.resolvedAt = now;
    const session = this.sessions.get(permission.sessionId);
    if (session && outcome === 'allowed') {
      const { agentId, tool, inputKey, order } = permission;
      session.allowedHere = [...session.allowedHere, { agentId, tool, inputKey, order, at: now }].slice(-MAX_ALLOWED_KEPT);
    }
    if (session && session.base !== 'ended' && permission.agentId !== null) {
      // A subagent's request: the main agent's status (a question it asked, and since when) stays. One that
      // goes on to the app's card is kept apart, so the session still says something waits in the app.
      if (outcome === 'handed-to-app' || outcome === 'timed-out') {
        // What it takes to match the tool's later run, kept here: the card itself is swept after a while.
        session.subagentAppRequests.set(permission.id, {
          agentId: permission.agentId,
          tool: permission.tool,
          inputKey: permission.inputKey,
          order: permission.order,
          since: now,
        });
      }
    } else if (session && session.base !== 'ended' && !permission.questions) {
      if (outcome === 'allowed' || outcome === 'denied') setStatus(session, 'working', now);
      // The app's own card stays open and waits for the user.
      else if (outcome === 'handed-to-app' || outcome === 'timed-out') waitFor(session, 'permission', now);
      // Answered in the app, by allowing, rejecting or cancelling. If the tool runs, PostToolUse says so.
      else setStatus(session, 'done', now);
    }
    return true;
  }

  pendingCount(): number {
    let count = 0;
    for (const p of this.permissions.values()) if (p.outcome === null) count++;
    return count;
  }

  /** Drops what no longer belongs on the display. Returns true if anything changed. */
  sweep(now: number): boolean {
    let changed = false;
    for (const [id, p] of this.permissions) {
      if (p.resolvedAt !== null && now - p.resolvedAt >= SETTLED_VISIBLE_MS) {
        this.permissions.delete(id);
        changed = true;
      }
    }
    for (const [id, s] of this.sessions) {
      if (s.compacting !== null && now - s.compacting >= COMPACTING_MAX_MS) {
        s.compacting = null;
        changed = true;
      }
      if (s.provider === 'cursor' && s.base === 'working' && now - s.lastActivity >= SILENT_MAX_MS) {
        setStatus(s, 'unknown', now);
        changed = true;
      }
      const ended = s.endedAt !== null && now - s.endedAt >= ENDED_VISIBLE_MS;
      const idle = now - s.lastActivity >= IDLE_FORGET_MS;
      if ((ended || idle) && !this.hasAnyPermission(id)) {
        this.sessions.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  view(): { sessions: SessionView[]; permissions: PermissionView[] } {
    const sessions = [...this.sessions.values()]
      .map((s): SessionView => {
        const status = this.statusOf(s);
        const waiting = this.waitingInApp(s);
        return {
          id: s.id,
          provider: s.provider,
          project: s.project ?? projectName(s.cwd),
          cwd: s.cwd,
          title: s.title,
          status,
          since: this.sinceOf(s, status, waiting?.since ?? null),
          finishedAt: s.finishedAt,
          lastWords: s.lastWords,
          waitingFor: waiting?.reason ?? null,
          waitingSince: waiting?.since ?? null,
          question: waiting?.question ?? null,
          context: s.context,
          model: s.model ?? s.context?.model ?? null,
          effort: s.effort,
          mode: s.autoReview && (s.mode ?? 'default') === 'default' ? 'auto_review' : s.mode,
          background: s.background,
          stopped: s.stopped,
          failed: s.failed,
          denied: s.denied,
          step: stepOf(s),
          compacting: s.compacting,
          compacted: s.compacted,
          subagents: s.subagents.size,
          lastTool: s.lastTool,
          terminal: s.terminal,
          inT3: s.inT3,
          openable: sessionLink(s, this.t3Code) !== null,
          startedAt: s.startedAt,
          lastActivity: s.lastActivity,
          endedAt: s.endedAt,
        };
      })
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.lastActivity - a.lastActivity);

    // Permissions before questions, which stand much longer and would hide them; the oldest first. A settled one
    // keeps its place until it goes, so no other card takes it while a finger is on its way there.
    const inOrder = [...this.permissions.values()].sort((a, b) => Number(a.questions !== null) - Number(b.questions !== null) || a.receivedAt - b.receivedAt);
    const permissions = inOrder.map((p): PermissionView => {
      const session = this.sessions.get(p.sessionId);
      return {
        id: p.id,
        sessionId: p.sessionId,
        provider: session?.provider ?? 'claude',
        terminal: session?.terminal ?? false,
        inT3: session?.inT3 ?? false,
        project: session?.project ?? projectName(session?.cwd ?? ''),
        title: session?.title ?? null,
        tool: p.tool,
        input: p.questions ? {} : p.input,
        questions: p.questions,
        choices: p.choices,
        mode: session?.mode ?? null,
        mcpServer: p.mcpServer,
        receivedAt: p.receivedAt,
        holdUntil: p.holdUntil,
        outcome: p.outcome,
        resolvedAt: p.resolvedAt,
      };
    });
    return { sessions, permissions };
  }

  private statusOf(session: Session): SessionStatus {
    if (session.base === 'ended') return 'ended';
    const pending = this.pendingOf(session.id);
    if (pending.length > 0) return pending.every((p) => p.questions) ? 'waiting' : 'permission';
    return this.waitingInApp(session) ? 'waiting' : session.base;
  }

  /** Since when a session has the status it shows: a request's or a question's own time, else the board's. */
  private sinceOf(session: Session, status: SessionStatus, waitingSince: number | null): number | null {
    if (status === 'unknown') return null;
    if (status !== 'permission' && status !== 'waiting') return session.since;
    const cards = this.pendingOf(session.id).filter((p) => status === 'waiting' || !p.questions);
    const times = [...cards.map((p) => p.receivedAt), ...(status === 'waiting' && waitingSince !== null ? [waitingSince] : [])];
    return times.length > 0 ? Math.min(...times) : session.since;
  }

  /**
   * A tool ran or failed: it ends at most one request of the same agent and tool, still held or already at
   * the app's card, in one choice over both. With the input it is the oldest request with that input; a
   * second one with the same input stays open. Without the input it is the only candidate there is; with
   * more than one, the match is unsure and nothing ends. A held request ends as decided in the app. One
   * allowed on the display comes first: it is its own tool that ran.
   */
  private endToolRequest(session: Session, agentId: string | null, tool: string, input: Record<string, unknown> | undefined, now: number): Settlement[] {
    type Candidate = { order: number; inputKey: string; end: () => Settlement[] };
    const held = this.pendingOf(session.id)
      .filter((p) => p.agentId === agentId && p.tool === tool)
      .map((p): Candidate => ({ order: p.order, inputKey: p.inputKey, end: () => this.settleWhere((q) => q === p, 'decided-in-app', now) }));
    const atApp = [...session.subagentAppRequests]
      .filter(([, r]) => r.agentId === agentId && r.tool === tool)
      .map(([id, r]): Candidate => ({
        order: r.order,
        inputKey: r.inputKey,
        end: () => {
          session.subagentAppRequests.delete(id);
          return [];
        },
      }));
    const allowed = session.allowedHere
      .filter((r) => r.agentId === agentId && r.tool === tool && now - r.at < ALLOWED_KEPT_MS)
      .map((r): Candidate => ({
        order: r.order,
        inputKey: r.inputKey,
        end: () => {
          session.allowedHere = session.allowedHere.filter((other) => other !== r);
          return [];
        },
      }));
    const candidates = [...allowed, ...[...held, ...atApp].sort((a, b) => a.order - b.order)];
    const inputKey = input ? canonicalJson(input) : null;
    const match = inputKey !== null ? candidates.find((c) => c.inputKey === inputKey) : candidates.length === 1 ? candidates[0] : undefined;
    return match ? match.end() : [];
  }

  /**
   * A question was answered, here or in the app: PostToolUse carries what was asked and the answers. It ends the
   * card with the same questions, first one whose answer was sent from here. That one is answered when the
   * answers are the ones sent; with others the app was faster, and when the tool failed nobody knows. Without what
   * was asked, only the single one there is.
   */
  private endQuestion(session: Session, agentId: string | null, input: Record<string, unknown> | undefined, failed: boolean, now: number): Settlement[] {
    const key = questionsKey(input);
    const mine = session.asked.filter((q) => q.agentId === agentId);
    const over = mine.find((q) => q.key === key) ?? (key === null && mine.length === 1 ? mine[0] : undefined);
    if (over) this.over(session, over);
    if (agentId !== null) return [];
    const waiting = [...this.permissions.values()]
      .filter((p) => p.sessionId === session.id && p.questions && (p.outcome === null || p.outcome === 'answer-sent' || p.outcome === 'answer-unconfirmed'))
      .sort((a, b) => a.order - b.order);
    const asked = key !== null ? waiting.filter((p) => p.inputKey === key) : waiting.length === 1 ? waiting : [];
    const card = asked.find((p) => p.answers && sameAnswers(input, p.answers)) ?? asked.find((p) => p.outcome === null) ?? asked[0];
    if (!card) return [];
    if (card.answers) {
      const same = failed ? null : sameAnswers(input, card.answers);
      if (same === null && (!failed || card.outcome === 'answer-unconfirmed')) return [];
      card.outcome = same === null ? 'answer-unconfirmed' : same ? 'answered' : 'decided-in-app';
      if (same === false) card.choices = card.answers = null;
    } else {
      card.outcome = 'decided-in-app';
    }
    card.resolvedAt = now;
    return [{ permission: card, outcome: card.outcome }];
  }

  /** Questions on the display, of one session or of all. */
  openQuestions(sessionId?: string): number {
    let count = 0;
    for (const p of this.permissions.values()) if (p.outcome === null && p.questions && (sessionId === undefined || p.sessionId === sessionId)) count++;
    return count;
  }

  private pendingOf(sessionId: string): Permission[] {
    return [...this.permissions.values()].filter((p) => p.sessionId === sessionId && p.outcome === null);
  }

  private hasAnyPermission(sessionId: string): boolean {
    for (const p of this.permissions.values()) if (p.sessionId === sessionId) return true;
    return false;
  }

  private settleWhere(test: (p: Permission) => boolean, outcome: PermissionOutcome, now: number): Settlement[] {
    const settled: Settlement[] = [];
    for (const p of this.permissions.values()) {
      if (p.outcome === null && test(p)) {
        p.outcome = outcome;
        p.resolvedAt = now;
        settled.push({ permission: p, outcome });
      }
    }
    return settled;
  }

  /** Keeps the number of sessions bounded: forgets the least recently active one without requests. */
  private makeRoom(): void {
    if (this.sessions.size < MAX_SESSIONS) return;
    const candidates = [...this.sessions.values()].filter((s) => !this.hasAnyPermission(s.id));
    candidates.sort((a, b) => a.lastActivity - b.lastActivity);
    const oldest = candidates[0];
    if (oldest) this.sessions.delete(oldest.id);
  }
}

function newSession(id: string, provider: Provider, cwd: string, now: number): Session {
  return {
    id,
    provider,
    cwd,
    title: null,
    project: null,
    base: 'done',
    since: now,
    finishedAt: null,
    lastWords: null,
    answer: null,
    waitingFor: null,
    waitingSince: null,
    question: null,
    wrapUp: null,
    openQuestion: null,
    subagentAppRequests: new Map(),
    allowedHere: [],
    asked: [],
    context: null,
    window: null,
    windowConfigured: false,
    model: null,
    effort: null,
    mode: null,
    autoReview: false,
    background: 0,
    stopped: null,
    failed: null,
    denied: null,
    blocked: null,
    steps: null,
    compacting: null,
    compacted: null,
    subagents: new Set(),
    lastTool: null,
    terminal: false,
    appSession: null,
    inT3: false,
    t3Thread: null,
    startedAt: now,
    lastActivity: now,
    endedAt: null,
  };
}

/** The step the session is at, while it works. */
function stepOf(session: Session): SessionView['step'] {
  if (session.base !== 'working' || !session.steps?.current) return null;
  const { items, current } = session.steps.list;
  return current === null ? null : { text: items[current]!.text, number: current + 1, of: items.length };
}

/** How the main agent runs, as far as its event says: model, effort, mode and the model's window. */
function noteRun(session: Session, event: HookEvent): void {
  if (event.model) session.model = event.model;
  if (event.effort?.level && EFFORT.test(event.effort.level)) session.effort = event.effort.level.toLowerCase();
  if (event.permission_mode) session.mode = MODES.has(event.permission_mode) ? (event.permission_mode as SessionMode) : null;
  const size = event.context_window?.context_window_size;
  if (size === undefined) return;
  if (session.window?.source === 'app' && session.window.model === session.model) return;
  session.window = { size, source: 'hook', model: session.model };
  fitWindow(session);
}

/** The window the agent named, in place of the one assumed from the model. */
function fitWindow(session: Session): void {
  if (!session.context || !session.window || session.windowConfigured) return;
  session.context = { ...session.context, size: Math.max(session.window.size, session.context.used) };
}

/**
 * What a session waits for besides questions (Board.waitingInApp), most telling first: a question the main agent
 * asked without waiting, the main agent's own question, input or permission, a subagent's request open at the app's card. Null
 * when it waits for nothing.
 */
function waitingOf(session: Session): { reason: WaitingFor; since: number | null; question: string | null } | null {
  if (session.openQuestion) return { reason: 'question', since: session.openQuestion.since, question: session.openQuestion.question };
  const main = session.base === 'waiting' ? session.waitingFor : null;
  if (main !== null) return { reason: main, since: session.waitingSince, question: session.question };
  if (session.subagentAppRequests.size > 0) {
    const since = Math.min(...[...session.subagentAppRequests.values()].map((request) => request.since));
    return { reason: 'permission', since, question: null };
  }
  return null;
}

/** Last part of a path, Windows or POSIX. */
export function projectName(cwd: string): string {
  const parts = cwd.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? cwd;
}

/** JSON with sorted object keys, so equal inputs compare equal whatever their key order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
