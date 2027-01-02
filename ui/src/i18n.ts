// Every text of the display, in English and German. The language follows the system (the browser's
// languages): German if it comes first, English otherwise.
//
// SPDX-License-Identifier: Apache-2.0

import type {
  CalendarProblem,
  ChecksState,
  Failure,
  GitHubProblem,
  HardwareProblem,
  OpenedIn,
  PermissionOutcome,
  Provider,
  RejectionReason,
  SessionMode,
  SessionStatus,
  StoppedBy,
  UptimeKumaProblem,
  WaitingFor,
} from '../../src/shared/protocol.js';

export type Lang = 'en' | 'de';
export type TimeUnit = 's' | 'min' | 'h' | 'd';

export interface Texts {
  queueTitle: string;
  agentsTitle: string;
  answersTitle: string;
  allClear: string;
  noSessions: string;
  status: Record<SessionStatus, string>;
  /** Why a session waits for an answer in the app. */
  waitingFor: Record<WaitingFor, string>;
  /** Stopped at an action that the agent's own check blocked, and which tool it was. */
  blockedAt: (tool: string) => string;
  /** A turn that came to its end and that nobody has looked at yet. */
  newlyDone: string;
  /** What the agents' title says: how many wait, are newly done and work; what is none is left out. */
  agentsSummary: (counts: { waiting: number; failed: number; newlyDone: number; working: number }) => string;
  /** What the waiting column's title says: how many, and since when the longest waits (null: only just). */
  waitingSummary: (n: number, longest: string | null) => string;
  since: (duration: string) => string;
  /** Behind the name of a session that shares it: since when it is known, "since 14:05". */
  startedAt: (time: string) => string;
  pullsTitle: string;
  /** The line behind which the pull requests stand while a card is there. */
  pullsMore: (n: number) => string;
  failed: (n: number) => string;
  projects: (n: number) => string;
  /** The name of the mark in front of a draft's title. */
  draft: string;
  /** The name of the mark in front of a pull request that cannot be merged for conflicts with its base. */
  conflict: string;
  /** The line behind which Dependabot's pull requests stand (two or more). */
  updates: (n: number) => string;
  /** Its tooltip, closed and open. */
  showUpdates: string;
  hideUpdates: string;
  checks: Record<ChecksState, string>;
  /** A problem says what happened; its fix says how to fix it, commands in backticks. */
  github: {
    asking: string;
    synced: (ago: string) => string;
    problem: Record<GitHubProblem, string>;
    fix: Record<GitHubProblem, string>;
  };
  hardwareTitle: string;
  parts: { cpu: string; gpu: string; memory: string };
  hardware: { asking: string; starting: string; problem: Record<HardwareProblem, string>; fix: Record<HardwareProblem, string> };
  /** The column of Uptime Kuma's monitors. */
  monitorsTitle: string;
  monitorStatus: { down: string; pending: string };
  /** Beside the title when several fail. */
  monitorsFailing: (n: number) => string;
  /** The monitors that do not fail, as numbers only: "35 up", "1 in maintenance". */
  monitorsUp: (n: number, failing: number) => string;
  monitorsMaintenance: (n: number) => string;
  monitorsNone: string;
  uptimeKuma: {
    asking: string;
    synced: (ago: string) => string;
    problem: Record<UptimeKumaProblem, string>;
    fix: Record<UptimeKumaProblem, string>;
  };
  /** The title over the plans' limits; values an hour old or more say so per provider: "Claude 3 h ago". */
  plansTitle: string;
  /** A limit's window by its length in minutes: "5 h", "Week". */
  planWindow: (minutes: number) => string;
  /** When a limit's window starts again: "until 14:20", "until Fri". */
  resets: (at: string) => string;
  /** The limit is used up before that, at the pace so far: until which day or time it lasts; null: until today. */
  runsOut: (at: string | null) => string;
  /** The day of the week, short. */
  weekday: (ms: number) => string;
  /** A number with the given decimals, in the language's way. */
  number: (n: number, decimals: number) => string;
  allow: string;
  deny: string;
  inApp: string;
  /** The same for a session of Codex' command line, whose own card shows in its terminal. */
  inTerminal: string;
  /** The same for a session of T3 Code. */
  inT3: string;
  outcome: Record<PermissionOutcome, string>;
  hubDisconnected: string;
  hubDisconnectedFix: string;
  /** Requests the hub turned away: how many, and when and why the last; the reason never quotes a request. */
  rejected: {
    title: (count: number) => string;
    detail: (ago: string, reason: string) => string;
    reasons: Record<RejectionReason, string>;
  };
  /** The raw hook log is on. */
  rawLog: { title: string; fix: string };
  newRelease: { title: (version: string) => string; fix: (version: string) => string };
  /** The LibreHardwareMonitor set up is older than the one this Stellwerk pins. */
  hardwareDue: { title: (version: string) => string; fix: string };
  /** The display was opened without its start file. */
  notSignedIn: string;
  notSignedInFix: string;
  ago: (n: number, unit: TimeUnit) => string;
  justNow: string;
  /** Days as a length of time. */
  days: (n: number) => string;
  /** The line behind which the sessions that ended or rest wait, closed and open. */
  restingMore: (n: number, newlyDone: number) => string;
  decisionsTitle: (n: number) => string;
  /** A session's details, opened by a tap on it. */
  details: {
    state: string;
    project: string;
    agent: string;
    folder: string;
    context: string;
    contextOf: (usedK: string, sizeK: string, percent: string) => string;
    subagents: string;
    lastTool: string;
    /** The step the agent is at, in its own words, in place of the last tool. */
    step: string;
    stepOf: (number: number, of: number, text: string) => string;
    session: string;
    unknown: string;
    none: string;
    note: string;
    /** In place of the context and the last tool, which Cursor does not tell either. */
    cursorSilent: string;
    mode: string;
    background: string;
    stillRunning: (n: number) => string;
    lastTurn: string;
    stoppedBy: Record<StoppedBy, string>;
    denied: string;
    compacted: string;
    byHand: string;
    byItself: string;
  };
  /** The session's context is being compacted. */
  compacting: string;
  /** A turn that ended at an error, by why; the hub's own kinds, never the app's message. */
  failures: Record<Failure, string>;
  /** A finished turn that was stopped, and one that left something running in the background. */
  stopped: string;
  stillRunning: string;
  /** Effort levels by the agent's name for them; one that is missing here shows as it is. */
  efforts: Readonly<Record<string, string>>;
  /** How a session handles permissions: a word for its label, and what that means for Stellwerk. */
  modes: Record<SessionMode, { short: string; long: string }>;
  /** How a request ended, shortly, for the list of the last decisions. */
  decided: Record<PermissionOutcome, string>;
  restingHide: string;
  /** Whose agent a session is, shown for every session alike. */
  providers: Record<Provider, string>;
  /** Codex' command line, in place of the provider's name. */
  codexCli: string;
  /** The app that runs other agents' sessions. */
  t3Code: string;
  /** A moment ago, short (with the provider, in place of "just now"). */
  now: string;
  /** The context ring of an agent: how full, as its name and tooltip; or not known yet. */
  context: (percent: string) => string;
  contextUnknown: string;
  alreadyDecided: string;
  notOpen: string;
  /** A tap on a card that had only just come or moved there. */
  tooSoon: string;
  /** The hub did not take an answer, which should not happen: it was not one of those offered. */
  notTaken: string;
  /** The main button below questions. */
  send: string;
  severalAnswers: string;
  /** What a question's card is called, in place of the tool. */
  question: string;
  /** Below the questions: what an answer means, by how the session handles permissions. */
  answerNote: { asks: (mode: string) => string; auto: string; free: string };
  /** The button in a session's details that opens it in its app ("Claude", "Codex", "T3 Code"). */
  openIn: (app: string) => string;
  /** A tap on a pull request opens it in the browser: its tooltip. */
  openPull: string;
  /** A tap on a failing monitor opens it in Uptime Kuma: its tooltip. */
  openMonitor: string;
  /** Opening did not work: there is nothing to open for it any more, or the shell failed. */
  openUnknown: string;
  openFailed: string;
  /** Said at once after a tap that opens something, while the app takes its time. */
  opening: Record<OpenedIn, string>;
  command: string;
  file: string;
  changes: (n: number) => string;
  /** The old and the new text of a change. */
  before: string;
  after: string;
  content: string;
  replaceAll: string;
  server: string;
  tool: string;
  moreParameters: string;
  /** Above a request whose input has characters that show nothing or turn the text (visible.ts). */
  hiddenCharacters: string;
  /** Below a command that is longer than its box, until its end was in view; a tap shows the next part. */
  readOn: string;
  address: string;
  query: string;
  /** The pages one swipes between: the row of their tabs, each one's name (tooltip and screen readers), and how much waits on the first. */
  pages: { title: string; agents: string; calendar: string; waiting: (n: number) => string };
  calendarTitle: string;
  tasksTitle: string;
  issuesTitle: string;
  /** The event running now, and the next one. */
  nowTitle: string;
  nextTitle: string;
  /** When the next one starts, within the hour. */
  inMinutes: (n: number) => string;
  /** When the one running now ends. */
  until: (time: string) => string;
  allDay: string;
  today: string;
  tomorrow: string;
  /** A day of the agenda: "Mon 9 Nov". */
  day: (ms: number) => string;
  noEvents: string;
  noTasks: string;
  /** A task's due date: overdue for some days, due today, tomorrow or on a day. */
  due: { overdue: (days: number) => string; today: (time: string | null) => string; tomorrow: (time: string | null) => string; on: (day: string) => string };
  /** A task of high priority (1 to 4): the name of its mark. */
  highPriority: string;
  /** A tap on an issue opens it in the browser: its tooltip. */
  openIssue: string;
  calendar: {
    /** After the calendar's name and a colon. */
    problem: Record<CalendarProblem, string>;
    fix: Record<CalendarProblem, string>;
  };
  /** The issues assigned to me could not be asked. */
  issues: { problem: string; fix: string };
}

const en: Texts = {
  queueTitle: 'Waiting for you',
  agentsTitle: 'Agents',
  answersTitle: 'Answer in the app',
  allClear: 'All signals clear.',
  noSessions: 'No session reported yet.',
  status: {
    permission: 'Waiting for approval',
    waiting: 'Waiting for you',
    working: 'Working',
    done: 'Done',
    unknown: 'Unknown',
    ended: 'Ended',
  },
  waitingFor: {
    question: 'Question',
    plan: 'Plan',
    input: 'Needs input',
    permission: 'Permission',
    blocked: 'Blocked',
  },
  blockedAt: (tool) => `Blocked: ${tool}`,
  newlyDone: 'Newly done',
  agentsSummary: ({ waiting, failed, newlyDone, working }) =>
    [waiting > 0 && `${waiting} waiting`, failed > 0 && (failed === 1 ? '1 error' : `${failed} errors`), newlyDone > 0 && `${newlyDone} newly done`, working > 0 && `${working} working`].filter(Boolean).join(' · '),
  waitingSummary: (n, longest) => (longest === null ? `${n}` : n === 1 ? `1 · for ${longest}` : `${n} · longest for ${longest}`),
  since: (d) => `for ${d}`,
  startedAt: (time) => `since ${time}`,
  pullsTitle: 'Pull requests',
  pullsMore: (n) => (n === 1 ? '1 pull request' : `${n} pull requests`),
  failed: (n) => `${n} failed`,
  projects: (n) => (n === 1 ? '1 project' : `${n} projects`),
  draft: 'Draft',
  conflict: 'Conflict',
  updates: (n) => `${n} dependency updates`,
  showUpdates: 'Show the updates',
  hideUpdates: 'Hide the updates',
  checks: { passing: 'Checks passed', failing: 'Checks failed', pending: 'Checks running', none: 'No checks' },
  github: {
    asking: 'GitHub: asking',
    synced: (ago) => `GitHub: updated ${ago}`,
    problem: {
      rejected: 'GitHub: token rejected',
      forbidden: 'GitHub: no access',
      'not-found': 'GitHub: owner not found',
      unreachable: 'GitHub: not reachable',
      unexpected: 'GitHub: unexpected answer',
      'too-many': 'GitHub: too many results',
    },
    fix: {
      rejected: 'Create a new token and run `stellwerk github token`.',
      forbidden: 'The token needs "Pull requests: Read" and "Actions: Read". If only the rate limit is reached, it goes on by itself.',
      'not-found': 'Check the name and set the token again: `stellwerk github token --owner NAME`.',
      unreachable: 'Check the internet connection; the hub asks again by itself.',
      unexpected: 'The hub asks again by itself. If it stays, see `hub.log`.',
      'too-many': 'A list has more than 1000 entries; Stellwerk shows none rather than an incomplete one. Give the token fewer repositories.',
    },
  },
  hardwareTitle: 'Hardware',
  parts: { cpu: 'CPU', gpu: 'GPU', memory: 'RAM' },
  hardware: {
    asking: 'Hardware: asking',
    starting: 'Hardware: monitor starting …',
    problem: {
      'not-running': 'Hardware: monitor not running',
      rejected: 'Hardware: password rejected',
      unexpected: 'Hardware: unexpected answer',
    },
    fix: {
      'not-running': 'The hub starts it again by itself; if not, run `stellwerk restart`.',
      rejected: 'Run `stellwerk hardware install` again as administrator.',
      unexpected: 'Run `stellwerk hardware install` again as administrator.',
    },
  },
  monitorsTitle: 'Monitoring',
  monitorStatus: { down: 'Down', pending: 'Retrying' },
  monitorsFailing: (n) => `${n} failing`,
  monitorsUp: (n, failing) => (failing > 0 ? `${n} others up` : `${n} up`),
  monitorsMaintenance: (n) => `${n} in maintenance`,
  monitorsNone: 'No monitors reported.',
  uptimeKuma: {
    asking: 'Uptime Kuma: asking',
    synced: (ago) => `Uptime Kuma: updated ${ago}`,
    problem: {
      unreachable: 'Uptime Kuma: not reachable',
      rejected: 'Uptime Kuma: key rejected',
      unexpected: 'Uptime Kuma: unexpected answer',
    },
    fix: {
      unreachable: 'Check that Uptime Kuma runs at its address; the hub asks again by itself.',
      rejected: 'Create a new API key in Uptime Kuma and run `stellwerk kuma key`.',
      unexpected: 'Check the address and set it again: `stellwerk kuma key --url ADDRESS`.',
    },
  },
  plansTitle: 'Plan usage',
  planWindow: (m) =>
    m === 10_080 ? 'Week' : m % 1440 === 0 ? (m === 1440 ? 'Day' : `${m / 1440} days`) : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`,
  resets: (at) => `until ${at}`,
  runsOut: (at) => `runs out ${at ?? 'today'}`,
  weekday: (ms) => new Date(ms).toLocaleDateString('en', { weekday: 'short' }),
  number: (n, decimals) => n.toLocaleString('en', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  allow: 'Allow',
  deny: 'Deny',
  inApp: 'In the app',
  inTerminal: 'In the terminal',
  inT3: 'In T3 Code',
  outcome: {
    allowed: 'Allowed',
    denied: 'Denied',
    'handed-to-app': 'Handed to the app',
    'decided-in-app': 'Decided in the app',
    aborted: 'Cancelled',
    'timed-out': 'Time is up, continue in the app',
    'answer-sent': 'Sent',
    answered: 'Answered',
    'answer-unconfirmed': 'Not confirmed, look in the app',
  },
  hubDisconnected: 'Hub disconnected, reconnecting',
  hubDisconnectedFix: 'If it does not come back, start it again: `stellwerk restart` on Windows, `stellwerk serve` on macOS and Linux. Then reload the display.',
  rejected: {
    title: (n) => (n === 1 ? '1 request turned away' : `${n} requests turned away`),
    detail: (ago, reason) => `The last one ${ago}: ${reason}.` + ' More in `hub.log`.',
    reasons: {
      token: 'missing or wrong token',
      'hook-data': 'hook data the hub could not take',
      foreign: 'a request from elsewhere (host, origin or address)',
      display: 'a display not signed in, or a broken display connection',
    },
  },
  rawLog: {
    title: 'Raw hook log is on',
    fix: 'It holds prompts and code. Set `debugRawLog` to false in `config.json` (or start without `--debug-raw`), restart the hub and run `stellwerk raw-log delete`.',
  },
  newRelease: {
    title: (version) => `Stellwerk ${version} is out`,
    fix: (version) => `Download \`stellwerk-${version}.zip\` and \`SHA256SUMS\` from its release on GitHub, then run \`stellwerk update stellwerk-${version}.zip\`.`,
  },
  hardwareDue: {
    title: (version) => `LibreHardwareMonitor ${version} is due`,
    fix: 'Run `stellwerk hardware install` again as administrator.',
  },
  notSignedIn: 'Display not signed in',
  notSignedInFix: 'Open it with its start file, `display.html`: `stellwerk status` says where it is. On Windows `stellwerk restart` opens it too.',
  ago: (n, unit) => (unit === 'd' ? `${n} days ago` : `${n} ${unit} ago`),
  days: (n) => `${n} days`,
  justNow: 'just now',
  restingMore: (n, newlyDone) => `${n} ended or at rest${newlyDone > 0 ? ` · ${newlyDone} newly done` : ''}`,
  decisionsTitle: (n) => (n === 1 ? 'The last decision' : `The last ${n} decisions`),
  details: {
    state: 'State',
    project: 'Project',
    agent: 'Agent',
    folder: 'Folder',
    context: 'Context',
    contextOf: (used, size, percent) => `${used}k of ${size}k (${percent} %)`,
    subagents: 'Subagents',
    lastTool: 'Last tool',
    step: 'Step',
    stepOf: (number, of, text) => `${number} of ${of} · ${text}`,
    session: 'Session',
    unknown: 'not known',
    none: 'none yet',
    note: 'Note',
    cursorSilent: 'Cursor does not say when it waits for you. Stellwerk only sees when it starts and when it is done.',
    mode: 'Permissions',
    background: 'Background',
    stillRunning: (n) => `${n} still running when the turn ended`,
    lastTurn: 'Last turn',
    stoppedBy: { user: 'stopped by you', session: 'stopped by another session', system: 'stopped by the system', unknown: 'stopped' },
    denied: 'Turned down',
    compacted: 'Compacted',
    byHand: 'by hand',
    byItself: 'by itself',
  },
  compacting: 'Compacting',
  failures: {
    limit: 'Error: limit reached',
    provider: 'Error: problem at the provider',
    'sign-in': 'Error: check the sign-in',
    billing: 'Error: check the billing',
    model: 'Error: model not found',
    'too-long': 'Error: answer too long',
    other: 'Error',
  },
  stopped: 'Stopped',
  stillRunning: 'Done · still running',
  efforts: { low: 'low', medium: 'medium', high: 'high', xhigh: 'extra high', max: 'maximum' },
  modes: {
    default: { short: 'Asks', long: 'asks first' },
    plan: { short: 'Plan', long: 'only plans, changes nothing' },
    acceptEdits: { short: 'Edits freely', long: 'edits files without asking; that passes Stellwerk by' },
    auto: { short: 'Auto', long: 'mostly decides itself; that passes Stellwerk by' },
    dontAsk: { short: 'Never asks', long: 'never asks; what is not allowed is turned down' },
    bypassPermissions: { short: 'Unchecked', long: 'runs everything unchecked; that passes Stellwerk by' },
    auto_review: { short: 'Auto review', long: 'Codex reviews requests itself; that passes Stellwerk by' },
  },
  decided: {
    allowed: 'Allowed',
    denied: 'Denied',
    'handed-to-app': 'To the app',
    'decided-in-app': 'In the app',
    aborted: 'Cancelled',
    'timed-out': 'Time up',
    'answer-sent': 'Sent',
    answered: 'Answered',
    'answer-unconfirmed': 'Not confirmed',
  },
  restingHide: 'Hide those ended or at rest',
  providers: { claude: 'Claude', codex: 'Codex', cursor: 'Cursor' },
  codexCli: 'Codex CLI',
  t3Code: 'T3 Code',
  now: 'now',
  context: (percent) => `Context ${percent} used`,
  contextUnknown: 'Context not known yet',
  alreadyDecided: 'Already decided.',
  notOpen: 'This request is no longer open.',
  tooSoon: 'The card had only just moved there. Tap again.',
  notTaken: 'That answer was not taken. Answer in the app.',
  send: 'Send',
  severalAnswers: 'Several answers possible',
  question: 'Question',
  answerNote: {
    asks: (mode) => `Mode last seen: "${mode}". An answer allows no tool call.`,
    auto: 'In auto mode your answer can count as consent.',
    free: 'The agent can act on your answer without asking again.',
  },
  openIn: (app) => `Open in ${app}`,
  openPull: 'Open in the browser',
  openMonitor: 'Open in Uptime Kuma',
  openUnknown: 'There is nothing to open for it.',
  openFailed: 'It could not be opened.',
  opening: { claude: 'Opening in Claude …', codex: 'Opening in Codex …', t3: 'Opening in T3 Code …', browser: 'Opening in the browser …' },
  command: 'Command',
  file: 'File',
  changes: (n) => (n === 1 ? '1 change' : `${n} changes`),
  before: 'Before',
  after: 'After',
  content: 'Content',
  replaceAll: 'replaces every occurrence',
  server: 'Server',
  tool: 'Tool',
  moreParameters: 'More parameters',
  hiddenCharacters: 'Contains hidden characters, written out here as ‹U+…›',
  readOn: 'Goes on below. Read to the end to allow.',
  address: 'Address',
  query: 'Search',
  pages: { title: 'Pages', agents: 'Agents and approvals', calendar: 'Calendar and tasks', waiting: (n) => (n === 1 ? '1 waits for you' : `${n} wait for you`) },
  calendarTitle: 'Calendar',
  tasksTitle: 'Tasks',
  issuesTitle: 'GitHub issues',
  nowTitle: 'Now',
  nextTitle: 'Next',
  inMinutes: (n) => `in ${n} min`,
  until: (time) => `until ${time}`,
  allDay: 'All day',
  today: 'Today',
  tomorrow: 'Tomorrow',
  day: (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
  noEvents: 'No events in the next seven days.',
  noTasks: 'No open tasks.',
  due: { overdue: (days) => (days === 1 ? 'overdue since yesterday' : `overdue for ${days} days`), today: (t) => (t ? `due today ${t}` : 'due today'), tomorrow: (t) => (t ? `due tomorrow ${t}` : 'due tomorrow'), on: (d) => `due ${d}` },
  highPriority: 'High priority',
  openIssue: 'Open in the browser',
  calendar: {
    problem: {
      rejected: 'link or password turned down',
      'not-found': 'the link leads nowhere',
      unreachable: 'not reachable',
      unexpected: 'unreadable answer',
    },
    fix: {
      rejected: 'Set it up again: `stellwerk calendar add NAME`.',
      'not-found': 'Set it up again with its new link: `stellwerk calendar add NAME`.',
      unreachable: 'The hub asks again by itself; until then the events of before stay.',
      unexpected: 'Is it an iCalendar link? More in `hub.log`.',
    },
  },
  issues: { problem: 'GitHub: issues not readable', fix: 'The token needs "Issues: Read" as well. More in `hub.log`.' },
};

/** "seit 3 Tagen", not "seit 3 Tage". */
const dative = (time: string) => time.replace(/Tage$/, 'Tagen');

const de: Texts = {
  queueTitle: 'Wartet auf dich',
  agentsTitle: 'Agenten',
  answersTitle: 'In der App beantworten',
  allClear: 'Alle Signale auf Fahrt.',
  noSessions: 'Noch keine Sitzung gemeldet.',
  status: {
    permission: 'Wartet auf Freigabe',
    waiting: 'Wartet auf dich',
    working: 'Arbeitet',
    done: 'Fertig',
    unknown: 'Unbekannt',
    ended: 'Beendet',
  },
  waitingFor: {
    question: 'Rückfrage',
    plan: 'Plan',
    input: 'Braucht eine Eingabe',
    permission: 'Freigabe',
    blocked: 'Blockiert',
  },
  blockedAt: (tool) => `Blockiert: ${tool}`,
  newlyDone: 'Neu fertig',
  agentsSummary: ({ waiting, failed, newlyDone, working }) =>
    [
      waiting > 0 && (waiting === 1 ? '1 wartet' : `${waiting} warten`),
      failed > 0 && `${failed} Fehler`,
      newlyDone > 0 && `${newlyDone} neu fertig`,
      working > 0 && (working === 1 ? '1 arbeitet' : `${working} arbeiten`),
    ]
      .filter(Boolean)
      .join(' · '),
  waitingSummary: (n, longest) => (longest === null ? `${n}` : n === 1 ? `1 · seit ${dative(longest)}` : `${n} · am längsten seit ${dative(longest)}`),
  since: (d) => `seit ${dative(d)}`,
  startedAt: (time) => `seit ${time}`,
  pullsTitle: 'Pull Requests',
  pullsMore: (n) => (n === 1 ? '1 Pull Request' : `${n} Pull Requests`),
  failed: (n) => `${n} fehlgeschlagen`,
  projects: (n) => (n === 1 ? '1 Projekt' : `${n} Projekte`),
  draft: 'Entwurf',
  conflict: 'Konflikt',
  updates: (n) => `${n} Abhängigkeits-Updates`,
  showUpdates: 'Updates zeigen',
  hideUpdates: 'Updates ausblenden',
  checks: { passing: 'Checks bestanden', failing: 'Checks fehlgeschlagen', pending: 'Checks laufen', none: 'Keine Checks' },
  github: {
    asking: 'GitHub: wird abgefragt',
    synced: (ago) => `GitHub: aktualisiert ${ago}`,
    problem: {
      rejected: 'GitHub: Token abgelehnt',
      forbidden: 'GitHub: kein Zugriff',
      'not-found': 'GitHub: Besitzer nicht gefunden',
      unreachable: 'GitHub: nicht erreichbar',
      unexpected: 'GitHub: unerwartete Antwort',
      'too-many': 'GitHub: zu viele Ergebnisse',
    },
    fix: {
      rejected: 'Lege einen neuen Token an und führe `stellwerk github token` aus.',
      forbidden: 'Der Token braucht „Pull requests: Read“ und „Actions: Read“. Ist nur das Limit erreicht, geht es von selbst weiter.',
      'not-found': 'Prüfe den Namen und lege den Token neu an: `stellwerk github token --owner NAME`.',
      unreachable: 'Prüfe die Internetverbindung; der Hub fragt von selbst wieder.',
      unexpected: 'Der Hub fragt von selbst wieder. Bleibt es so, steht mehr in `hub.log`.',
      'too-many': 'Eine Liste hat mehr als 1000 Einträge; Stellwerk zeigt sie lieber gar nicht als unvollständig. Gib dem Token weniger Repositories.',
    },
  },
  hardwareTitle: 'Hardware',
  parts: { cpu: 'CPU', gpu: 'GPU', memory: 'RAM' },
  hardware: {
    asking: 'Hardware: wird abgefragt',
    starting: 'Hardware: Monitor startet …',
    problem: {
      'not-running': 'Hardware: Monitor läuft nicht',
      rejected: 'Hardware: Passwort abgelehnt',
      unexpected: 'Hardware: unerwartete Antwort',
    },
    fix: {
      'not-running': 'Der Hub startet ihn von selbst neu; sonst `stellwerk restart`.',
      rejected: 'Führe `stellwerk hardware install` als Administrator erneut aus.',
      unexpected: 'Führe `stellwerk hardware install` als Administrator erneut aus.',
    },
  },
  monitorsTitle: 'Überwachung',
  monitorStatus: { down: 'Ausgefallen', pending: 'Prüft erneut' },
  monitorsFailing: (n) => `${n} gestört`,
  monitorsUp: (n, failing) => (failing > 0 ? `${n} weitere in Ordnung` : `${n} in Ordnung`),
  monitorsMaintenance: (n) => `${n} in Wartung`,
  monitorsNone: 'Noch keine Monitore gemeldet.',
  uptimeKuma: {
    asking: 'Uptime Kuma: wird abgefragt',
    synced: (ago) => `Uptime Kuma: aktualisiert ${ago}`,
    problem: {
      unreachable: 'Uptime Kuma: nicht erreichbar',
      rejected: 'Uptime Kuma: Schlüssel abgelehnt',
      unexpected: 'Uptime Kuma: unerwartete Antwort',
    },
    fix: {
      unreachable: 'Prüfe, ob Uptime Kuma unter seiner Adresse läuft; der Hub fragt von selbst wieder.',
      rejected: 'Lege in Uptime Kuma einen neuen API-Schlüssel an und führe `stellwerk kuma key` aus.',
      unexpected: 'Prüfe die Adresse und setze sie neu: `stellwerk kuma key --url ADRESSE`.',
    },
  },
  plansTitle: 'Abo-Nutzung',
  planWindow: (m) =>
    m === 10_080 ? 'Woche' : m % 1440 === 0 ? (m === 1440 ? 'Tag' : `${m / 1440} Tage`) : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`,
  resets: (at) => `bis ${at}`,
  runsOut: (at) => `reicht nur bis ${at ?? 'heute'}`,
  weekday: (ms) => new Date(ms).toLocaleDateString('de', { weekday: 'short' }),
  number: (n, decimals) => n.toLocaleString('de', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  allow: 'Erlauben',
  deny: 'Ablehnen',
  inApp: 'In der App',
  inTerminal: 'Im Terminal',
  inT3: 'In T3 Code',
  outcome: {
    allowed: 'Erlaubt',
    denied: 'Abgelehnt',
    'handed-to-app': 'An die App übergeben',
    'decided-in-app': 'In der App entschieden',
    aborted: 'Abgebrochen',
    'timed-out': 'Zeit abgelaufen, weiter in der App',
    'answer-sent': 'Gesendet',
    answered: 'Beantwortet',
    'answer-unconfirmed': 'Nicht bestätigt, sieh in der App nach',
  },
  hubDisconnected: 'Hub getrennt, verbinde neu',
  hubDisconnectedFix: 'Kommt er nicht zurück, starte ihn neu: `stellwerk restart` unter Windows, `stellwerk serve` unter macOS und Linux. Lade dann die Anzeige neu.',
  rejected: {
    title: (n) => (n === 1 ? '1 Anfrage abgelehnt' : `${n} Anfragen abgelehnt`),
    detail: (ago, reason) => `Zuletzt ${ago}: ${reason}.` + ' Mehr in `hub.log`.',
    reasons: {
      token: 'Token fehlt oder ist falsch',
      'hook-data': 'Hook-Daten, die der Hub nicht annehmen konnte',
      foreign: 'eine Anfrage von außerhalb (Host, Herkunft oder Adresse)',
      display: 'eine Anzeige ohne Anmeldung oder eine abgebrochene Verbindung',
    },
  },
  rawLog: {
    title: 'Rohprotokoll ist an',
    fix: 'Es enthält Prompts und Code. Setze `debugRawLog` in `config.json` auf false (oder starte ohne `--debug-raw`), starte den Hub neu und führe `stellwerk raw-log delete` aus.',
  },
  newRelease: {
    title: (version) => `Stellwerk ${version} ist da`,
    fix: (version) => `Lade \`stellwerk-${version}.zip\` und \`SHA256SUMS\` aus dem Release auf GitHub und führe \`stellwerk update stellwerk-${version}.zip\` aus.`,
  },
  hardwareDue: {
    title: (version) => `LibreHardwareMonitor ${version} steht an`,
    fix: 'Führe `stellwerk hardware install` als Administrator erneut aus.',
  },
  notSignedIn: 'Anzeige nicht angemeldet',
  notSignedInFix: 'Öffne sie über ihre Startdatei `display.html`: `stellwerk status` sagt, wo sie liegt. Unter Windows öffnet auch `stellwerk restart` sie.',
  ago: (n, unit) => (unit === 'd' ? `vor ${n} Tagen` : `vor ${n} ${unit}`),
  days: (n) => `${n} Tage`,
  justNow: 'gerade eben',
  restingMore: (n, newlyDone) => `${n} beendet oder in Ruhe${newlyDone > 0 ? ` · ${newlyDone} neu fertig` : ''}`,
  decisionsTitle: (n) => (n === 1 ? 'Die letzte Entscheidung' : `Die letzten ${n} Entscheidungen`),
  details: {
    state: 'Zustand',
    project: 'Projekt',
    agent: 'Agent',
    folder: 'Ordner',
    context: 'Kontext',
    contextOf: (used, size, percent) => `${used}k von ${size}k (${percent} %)`,
    subagents: 'Subagenten',
    lastTool: 'Zuletzt',
    step: 'Schritt',
    stepOf: (number, of, text) => `${number} von ${of} · ${text}`,
    session: 'Sitzung',
    unknown: 'unbekannt',
    none: 'noch keins',
    note: 'Hinweis',
    cursorSilent: 'Ob Cursor auf dich wartet, sieht Stellwerk nicht. Es erfährt nur, wann Cursor anfängt und wann es fertig ist.',
    mode: 'Freigaben',
    background: 'Hintergrund',
    stillRunning: (n) => (n === 1 ? '1 Aufgabe lief am Ende des Zugs noch' : `${n} Aufgaben liefen am Ende des Zugs noch`),
    lastTurn: 'Letzter Zug',
    stoppedBy: { user: 'von dir gestoppt', session: 'von einer anderen Sitzung gestoppt', system: 'vom System gestoppt', unknown: 'gestoppt' },
    denied: 'Abgelehnt',
    compacted: 'Verdichtet',
    byHand: 'von Hand',
    byItself: 'von selbst',
  },
  compacting: 'Verdichtet',
  failures: {
    limit: 'Fehler: Limit erreicht',
    provider: 'Fehler: Störung beim Anbieter',
    'sign-in': 'Fehler: Anmeldung prüfen',
    billing: 'Fehler: Abrechnung prüfen',
    model: 'Fehler: Modell nicht gefunden',
    'too-long': 'Fehler: Antwort zu lang',
    other: 'Fehler',
  },
  stopped: 'Gestoppt',
  stillRunning: 'Fertig · läuft noch',
  efforts: { low: 'niedrig', medium: 'mittel', high: 'hoch', xhigh: 'sehr hoch', max: 'maximal' },
  modes: {
    default: { short: 'Fragt nach', long: 'fragt nach' },
    plan: { short: 'Plan', long: 'plant nur, ändert nichts' },
    acceptEdits: { short: 'Ändert frei', long: 'ändert Dateien ohne Nachfrage, an Stellwerk vorbei' },
    auto: { short: 'Auto', long: 'entscheidet meist selbst, an Stellwerk vorbei' },
    dontAsk: { short: 'Fragt nie', long: 'fragt nie, nicht Erlaubtes wird abgelehnt' },
    bypassPermissions: { short: 'Ungeprüft', long: 'führt alles ungeprüft aus, an Stellwerk vorbei' },
    auto_review: { short: 'Prüft selbst', long: 'Codex prüft Anfragen selbst, an Stellwerk vorbei' },
  },
  decided: {
    allowed: 'Erlaubt',
    denied: 'Abgelehnt',
    'handed-to-app': 'An die App',
    'decided-in-app': 'In der App',
    aborted: 'Abgebrochen',
    'timed-out': 'Zeit abgelaufen',
    'answer-sent': 'Gesendet',
    answered: 'Beantwortet',
    'answer-unconfirmed': 'Nicht bestätigt',
  },
  restingHide: 'Beendete und ruhende ausblenden',
  providers: { claude: 'Claude', codex: 'Codex', cursor: 'Cursor' },
  codexCli: 'Codex CLI',
  t3Code: 'T3 Code',
  now: 'jetzt',
  context: (percent) => `Kontext ${percent} genutzt`,
  contextUnknown: 'Kontext noch unbekannt',
  alreadyDecided: 'Bereits entschieden.',
  notOpen: 'Diese Anfrage ist nicht mehr offen.',
  tooSoon: 'Die Karte war gerade erst dorthin gerückt. Tipp noch einmal.',
  notTaken: 'Diese Antwort wurde nicht angenommen. Antworte in der App.',
  send: 'Senden',
  severalAnswers: 'Mehrere Antworten möglich',
  question: 'Frage',
  answerNote: {
    asks: (mode) => `Modus zuletzt: „${mode}“. Eine Antwort erlaubt keinen Werkzeugaufruf.`,
    auto: 'Im Auto-Modus kann deine Antwort als Zustimmung zählen.',
    free: 'Der Agent kann nach deiner Antwort handeln, ohne noch einmal zu fragen.',
  },
  openIn: (app) => `In ${app} öffnen`,
  openPull: 'Im Browser öffnen',
  openMonitor: 'In Uptime Kuma öffnen',
  openUnknown: 'Dafür gibt es nichts zu öffnen.',
  openFailed: 'Ließ sich nicht öffnen.',
  opening: { claude: 'Öffnet in Claude …', codex: 'Öffnet in Codex …', t3: 'Öffnet in T3 Code …', browser: 'Öffnet im Browser …' },
  command: 'Befehl',
  file: 'Datei',
  changes: (n) => (n === 1 ? '1 Änderung' : `${n} Änderungen`),
  before: 'Vorher',
  after: 'Nachher',
  content: 'Inhalt',
  replaceAll: 'ersetzt jedes Vorkommen',
  server: 'Server',
  tool: 'Werkzeug',
  moreParameters: 'Weitere Parameter',
  hiddenCharacters: 'Enthält versteckte Zeichen, hier ausgeschrieben als ‹U+…›',
  readOn: 'Geht unten weiter. Zum Erlauben bis zum Ende lesen.',
  address: 'Adresse',
  query: 'Suche',
  pages: { title: 'Seiten', agents: 'Agenten und Freigaben', calendar: 'Kalender und Aufgaben', waiting: (n) => (n === 1 ? '1 wartet auf dich' : `${n} warten auf dich`) },
  calendarTitle: 'Kalender',
  tasksTitle: 'Aufgaben',
  issuesTitle: 'GitHub-Issues',
  nowTitle: 'Jetzt',
  nextTitle: 'Als Nächstes',
  inMinutes: (n) => `in ${n} min`,
  until: (time) => `bis ${time}`,
  allDay: 'Ganztägig',
  today: 'Heute',
  tomorrow: 'Morgen',
  day: (ms) => new Date(ms).toLocaleDateString('de', { weekday: 'short', day: 'numeric', month: 'short' }),
  noEvents: 'Keine Termine in den nächsten sieben Tagen.',
  noTasks: 'Keine offenen Aufgaben.',
  due: { overdue: (days) => (days === 1 ? 'seit gestern überfällig' : `seit ${days} Tagen überfällig`), today: (t) => (t ? `heute ${t} fällig` : 'heute fällig'), tomorrow: (t) => (t ? `morgen ${t} fällig` : 'morgen fällig'), on: (d) => `fällig ${d}` },
  highPriority: 'Hohe Priorität',
  openIssue: 'Im Browser öffnen',
  calendar: {
    problem: {
      rejected: 'Link oder Passwort abgelehnt',
      'not-found': 'Link führt ins Leere',
      unreachable: 'nicht erreichbar',
      unexpected: 'unlesbare Antwort',
    },
    fix: {
      rejected: 'Richte ihn neu ein: `stellwerk calendar add NAME`.',
      'not-found': 'Richte ihn mit seinem neuen Link neu ein: `stellwerk calendar add NAME`.',
      unreachable: 'Der Hub fragt von selbst wieder; bis dahin bleiben die Termine von vorher.',
      unexpected: 'Ist es ein iCalendar-Link? Mehr in `hub.log`.',
    },
  },
  issues: { problem: 'GitHub: Issues nicht lesbar', fix: 'Der Token braucht zusätzlich „Issues: Read“. Mehr in `hub.log`.' },
};

export function pickTexts(languages: readonly string[]): { lang: Lang; texts: Texts } {
  const first = (languages[0] ?? 'en').toLowerCase();
  return first.startsWith('de') ? { lang: 'de', texts: de } : { lang: 'en', texts: en };
}
