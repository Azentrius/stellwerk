// What the hub and the display say to each other over the WebSocket. Types only, shared by both.
//
// SPDX-License-Identifier: Apache-2.0

/**
 * Status of a session as the display shows it, most urgent first. 'unknown': shown since a restart of the
 * hub, which does not know what the session did in between, until its next event.
 */
export type SessionStatus = 'permission' | 'waiting' | 'working' | 'done' | 'unknown' | 'ended';

/**
 * What a waiting session waits for: an answer to a question, the approval of a plan, some input, a permission
 * whose card is open in the app, or somebody to look at an action its own check blocked, at which it stopped
 * (`denied` names the tool). One that only has no next prompt is done.
 */
export type WaitingFor = 'question' | 'plan' | 'input' | 'permission' | 'blocked';

/** Whose agent a session is: Claude Code (the Claude app or CLI), Codex (the Codex app) or Cursor, of which only the status is known. */
export type Provider = 'claude' | 'codex' | 'cursor';

/**
 * How a session handles permissions: the agent's own mode, or 'auto_review' when Codex' reviewer decides
 * ("approve for me"). In all but 'default' and 'plan' requests pass Stellwerk by, some or all of them.
 */
export type SessionMode = 'default' | 'plan' | 'acceptEdits' | 'auto' | 'dontAsk' | 'bypassPermissions' | 'auto_review';

/** Who stopped a turn before its end; 'unknown' when the agent does not say (Codex). */
export type StoppedBy = 'user' | 'session' | 'system' | 'unknown';

/**
 * Why a turn ended at an error, as far as it tells what to do: a limit is reached, the provider has a problem, the
 * sign-in or the billing needs a look, the model is not there, the answer grew too long; 'other' for the rest.
 */
export type Failure = 'limit' | 'provider' | 'sign-in' | 'billing' | 'model' | 'too-long' | 'other';

/** Tokens in a session's context now, and its model's context window. */
export interface ContextUsage {
  used: number;
  size: number;
  /** The model of the last answer, as the transcript names it; absent when not known (Codex). */
  model?: string;
}

export interface SessionView {
  id: string;
  provider: Provider;
  /** Last part of the working directory. */
  project: string;
  cwd: string;
  title: string | null;
  status: SessionStatus;
  /** Since when it has this status: the oldest open request, what it waits for, its prompt or its turn's end; null when unknown. */
  since: number | null;
  /** When its last turn came to its own end or to an error; null while it works, when it was stopped or waits for something. */
  finishedAt: number | null;
  /** The last one or two sentences of its last turn, or of the error it ended at, as plain text; null while it works or when not known. */
  lastWords: string | null;
  /** What waits in the app, also next to a card on the display; a question on the display is not it. */
  waitingFor: WaitingFor | null;
  waitingSince: number | null;
  /** While waiting for an answer: the question asked, from AskUserQuestion or the app's end-of-turn box. */
  question: string | null;
  /** How full the context is, from the transcript's token counts; null until known, also after a compaction. */
  context: ContextUsage | null;
  /** The model it runs with, as its events or its transcript name it; null until known. */
  model: string | null;
  /** The effort level of its last turn ("high"); null when the agent does not say. */
  effort: string | null;
  /** How it handles permissions; null until known. */
  mode: SessionMode | null;
  /** Commands and subagents that still ran in the background when its last turn ended; 0 while it works. */
  background: number;
  /** Its last turn was stopped, and by whom; null when it ended by itself or a new one began. */
  stopped: StoppedBy | null;
  /** Its last turn ended at an error (its status is 'done'), and why; null otherwise. */
  failed: Failure | null;
  /** The main agent's tool that the agent's own check turned down last (Claude Code's auto mode), and when. */
  denied: { name: string; at: number } | null;
  /** While it works: the step it is at, in the agent's own words, from the list the desktop app keeps; null without one. */
  step: { text: string; number: number; of: number } | null;
  /** Since when its context is being compacted; null when it is not. */
  compacting: number | null;
  /** When it was compacted last, and whether by hand; null when not since the hub runs. */
  compacted: { at: number; manual: boolean } | null;
  /** Subagents started and not yet stopped. */
  subagents: number;
  /** The tool that ran last in the session (any agent of it), and when; null until one ran. */
  lastTool: { name: string; at: number } | null;
  /** Runs in Codex' command line, not in an app: its own card for a request shows in the terminal. */
  terminal: boolean;
  /** Runs in T3 Code, in its desktop app or its page; the agent is still Claude or Codex. */
  inT3: boolean;
  /** A tap can open it in its app: a session of the Claude desktop app, a chat of the Codex app or a thread of T3 Code. */
  openable: boolean;
  /** When the hub first saw it, which tells two of the same name apart; null when not known. */
  startedAt: number | null;
  lastActivity: number;
  endedAt: number | null;
}

/** How a permission request ended. */
/** `answer-sent` until Claude Code says which answers the question tool ran with: then `answered`. */
export type PermissionOutcome =
  | 'allowed'
  | 'denied'
  | 'handed-to-app'
  | 'decided-in-app'
  | 'aborted'
  | 'timed-out'
  | 'answer-sent'
  | 'answered'
  | 'answer-unconfirmed';

/** One question of an AskUserQuestion request, with the answers the agent offers. */
export interface QuestionView {
  question: string;
  /** A word or two on what it is about; may be empty. */
  header: string;
  /** Several answers may be picked. */
  multiSelect: boolean;
  options: Array<{ label: string; description: string }>;
}

export interface PermissionView {
  id: string;
  sessionId: string;
  provider: Provider;
  /** The session runs in Codex' command line: the request's own card shows in the terminal. */
  terminal: boolean;
  /** The session runs in T3 Code, which shows the request's own card. */
  inT3: boolean;
  project: string;
  title: string | null;
  tool: string;
  /** The complete tool input, as Claude Code sent it; empty for questions. */
  input: Record<string, unknown>;
  /** The agent asks something instead of a permission: it is answered, not allowed. Null for a permission. */
  questions: QuestionView[] | null;
  /** The answers picked on a display, as numbers of the options per question; null until one was sent. */
  choices: number[][] | null;
  /** How the session handles permissions, which can give an answer more weight; null until known. */
  mode: SessionMode | null;
  mcpServer: string | null;
  receivedAt: number;
  /** When the hub hands the request to the app if nobody decides. */
  holdUntil: number;
  /** Null while the request is open. */
  outcome: PermissionOutcome | null;
  resolvedAt: number | null;
}

/** One of the last decisions on permission requests, for the display; never the whole input. */
export interface DecisionView {
  id: string;
  at: number;
  outcome: PermissionOutcome;
  tool: string;
  /** A short line of what it was about: a command's first line, a file, an address; may be empty. */
  what: string;
  project: string;
  title: string | null;
  /** Null for decisions read from an audit log written before it named the provider. */
  provider: Provider | null;
}

/**
 * Why the hub turned a request away, as the display names it: a missing or wrong token, hook data it could
 * not take, a request from elsewhere (foreign host or origin, an unknown path or target), a display that is
 * not signed in or broke its connection. Never the request's content.
 */
export type RejectionReason = 'token' | 'hook-data' | 'foreign' | 'display';

/** The tones at night, with sound on: as by day, at a quarter of their loudness, or none. */
export type NightSound = 'on' | 'quiet' | 'off';

export interface HubView {
  startedAt: number;
  lastEventAt: number | null;
  sound: boolean;
  /** The display dims after this long without anything new and without an open request; 0: never. */
  quietAfterMs: number;
  /** An open request reminds after this long: its card pulses, with sound the tones come again; 0: never. */
  remindAfterMs: number;
  /**
   * The night, in minutes of the day by the display's clock (from may be after to: over midnight); then the
   * display rests after a minute and goes darker than by day. Null: no night.
   */
  night: { from: number; to: number } | null;
  /** The tones at night (config nightSound). */
  nightSound: NightSound;
  /** Fingerprint of the display files the hub serves; a page served with another one loads itself again. */
  build: string;
  /**
   * Requests turned away since the last quiet hour: how many, the last one's time and reason, and until
   * when the display mentions them (an hour after the last); null when there were none.
   */
  rejected: { count: number; lastAt: number; until: number; reason: RejectionReason } | null;
  /** The raw hook log is on: it holds prompts and code. */
  rawLog: boolean;
  /** A newer release of Stellwerk on GitHub, its version (X.Y.Z); null when there is none or it is not known. */
  newRelease: string | null;
  /**
   * The LibreHardwareMonitor this Stellwerk pins (X.Y.Z), when the one set up is older: `stellwerk hardware
   * install` as administrator brings it. Null when it is the same or not known.
   */
  hardwareDue?: string | null;
}

/** The Actions runs on a pull request's head commit, summed up. */
export type ChecksState = 'passing' | 'failing' | 'pending' | 'none';

export interface PullRequestView {
  repo: string;
  number: number;
  title: string;
  author: string;
  draft: boolean;
  updatedAt: number;
  checks: ChecksState;
  /** GitHub cannot merge it for conflicts with its base; false while that is not known. */
  conflict: boolean;
}

/** Why the last question to GitHub failed. */
export type GitHubProblem = 'rejected' | 'forbidden' | 'not-found' | 'unreachable' | 'unexpected' | 'too-many';

export interface GitHubView {
  owner: string;
  /** When the list was last brought up to date; null before the first success. */
  syncedAt: number | null;
  problem: GitHubProblem | null;
  /** Why the last question for the issues assigned to me failed; absent when they are not asked for. */
  issuesProblem?: GitHubProblem | null;
}

/** An open issue of the owner's repositories that is assigned to the token's user. */
export interface IssueView {
  repo: string;
  number: number;
  title: string;
  updatedAt: number;
}

/** An event of a calendar set up with `stellwerk calendar add`. */
export interface EventView {
  /** The name the calendar was given. */
  source: string;
  title: string;
  start: number;
  /** As start for an event without length. An all-day one runs from midnight to midnight, the end not included. */
  end: number;
  allDay: boolean;
}

/** An open task of a task list set up with `stellwerk calendar add` (a Nextcloud list's export). */
export interface TaskView {
  source: string;
  title: string;
  /** An all-day due date at midnight; null without one. */
  due: number | null;
  dueAllDay: boolean;
  /** 1 (highest) to 9; null without one. */
  priority: number | null;
}

/** Why the last question for a calendar failed. */
export type CalendarProblem = 'rejected' | 'not-found' | 'unreachable' | 'unexpected';

export interface CalendarView {
  /** Today and the next six days, by start: what each calendar gave at its last answer. */
  events: EventView[];
  /** Overdue first, then by due date, those without one last. */
  tasks: TaskView[];
  /** When the last calendar was last asked with success; null before. */
  updatedAt: number | null;
  /** The calendars whose last question failed; their events and tasks are those of before. */
  problems: { source: string; problem: CalendarProblem }[];
}

/** Load in percent and temperature in °C of a processor; null where the sensor gives nothing. */
export interface Gauge {
  load: number | null;
  temperature: number | null;
}

export interface MemoryGauge {
  /** In percent. */
  load: number | null;
  /** In GB. */
  used: number | null;
  total: number | null;
}

/** What LibreHardwareMonitor reports, picked out: null for a part it does not report. */
export interface HardwareValues {
  cpu: Gauge | null;
  gpu: Gauge | null;
  memory: MemoryGauge | null;
}

/** Why the last question to LibreHardwareMonitor failed. */
export type HardwareProblem = 'not-running' | 'rejected' | 'unexpected';

export interface HardwareView {
  /** The hub just started LibreHardwareMonitor, which does not answer yet. */
  starting?: boolean;
  /** Null before the first answer and while there is a problem: old values would mislead. */
  values: HardwareValues | null;
  updatedAt: number | null;
  problem: HardwareProblem | null;
}

/** A monitor of Uptime Kuma that fails: down, or pending (Uptime Kuma tries again before it says down). */
export interface FailingMonitor {
  /** Uptime Kuma's id of the monitor: a tap opens its page there. */
  id: string;
  name: string;
  status: 'down' | 'pending';
  /** Since when the hub sees it so; null when it already was at the first answer the hub got. */
  since: number | null;
}

export interface MonitorCounts {
  /** Down first, then pending; the most recent first within each. */
  failing: FailingMonitor[];
  up: number;
  maintenance: number;
}

/** Why the last question to Uptime Kuma failed. */
export type UptimeKumaProblem = 'unreachable' | 'rejected' | 'unexpected';

export interface UptimeKumaView {
  /** Null before the first answer and while there is a problem: old states would mislead. */
  monitors: MonitorCounts | null;
  updatedAt: number | null;
  problem: UptimeKumaProblem | null;
}

/** One usage limit of a plan: how much of it is used in its window (five hours, a week). */
export interface PlanLimit {
  /** In percent of the limit, 0 to 100. */
  used: number;
  /** The window's length: 300 for five hours, 10080 for a week. */
  windowMinutes: number;
  /** When the window starts again; null when not recorded. */
  resetsAt: number | null;
  /** A model's own limit ("Fable"); absent for the limit of all models. */
  model?: string;
}

/** How much of a plan's usage limits is used, as the agent recorded it last. */
export interface PlanView {
  provider: Provider;
  /** Shortest window first. */
  limits: PlanLimit[];
  /** When the agent recorded these values. */
  recordedAt: number;
}

export interface StateMessage {
  type: 'state';
  /** The hub's clock when it sent the message. */
  now: number;
  sessions: SessionView[];
  /** The open requests and the ones settled in the last few seconds, the oldest first. */
  permissions: PermissionView[];
  /** Open pull requests, most recently updated first; empty without a GitHub token. */
  pullRequests: PullRequestView[];
  hub: HubView;
  /** Null when no GitHub token is set up. */
  github: GitHubView | null;
  /** Null when the hardware monitor is not set up. */
  hardware: HardwareView | null;
  /** The monitors of Uptime Kuma; null when it is not set up. */
  uptimeKuma: UptimeKumaView | null;
  /** The usage of the plans' limits, one entry per provider that recorded any. */
  plans: PlanView[];
  /** The last decisions on permission requests, newest first, also those of before a restart. */
  decisions: DecisionView[];
  /** Events and tasks of the calendars set up; null when none is. */
  calendar: CalendarView | null;
  /** The open issues assigned to me, most recently updated first; null when they are not asked for. */
  issues: IssueView[] | null;
}

export interface DecisionResultMessage {
  type: 'decision-result';
  id: string;
  ok: boolean;
  /** `invalid`: a decision on a question, or an answer that is not one of those offered. */
  reason?: 'already-decided' | 'unknown' | 'invalid';
}

/** Where a tap opens something: the Claude desktop app, the Codex app, the default browser. */
export type OpenedIn = 'claude' | 'codex' | 't3' | 'browser';

/**
 * How opening a session or a pull request went: on success where it opens, so the display can say so while
 * the app takes its time; `unknown` when it has no place to open, `busy` right after another.
 */
export interface OpenResultMessage {
  type: 'open-result';
  ok: boolean;
  opened?: OpenedIn;
  reason?: 'unknown' | 'busy' | 'failed';
}

export type ServerMessage = StateMessage | DecisionResultMessage | OpenResultMessage;

/** `app` releases the request without a decision; the app's own card then takes it. */
export type Decision = 'allow' | 'deny' | 'app';

export interface DecideMessage {
  type: 'decide';
  id: string;
  decision: Decision;
}

/**
 * The answers to a question: per question the numbers of the options picked, never a text. The hub takes the
 * words from the request it holds.
 */
export interface AnswerMessage {
  type: 'answer';
  id: string;
  choices: number[][];
}

/** Open a session in its app, or a pull request, an issue or a monitor in the default browser; the hub builds the link. */
export interface OpenMessage {
  type: 'open';
  target: { session: string } | { repo: string; number: number } | { repo: string; issue: number } | { monitor: string };
}

export type ClientMessage = DecideMessage | AnswerMessage | OpenMessage;
