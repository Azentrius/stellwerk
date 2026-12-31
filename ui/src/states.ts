// The design system's language for states, as the display speaks it: five kinds, each with its fixed icon,
// always with a word. A state never stands in colour alone, and gold is never a state. An error the user
// can fix says how, below what happened. Two places show the icon alone, and the word becomes its name and
// tooltip (`stateIcon`): the checks of a pull request, and a session, whose details say the word. What a session
// waits for shows with the same icon and its word in the column next to it.
//
// SPDX-License-Identifier: Apache-2.0

import type {
  ChecksState,
  FailingMonitor,
  GitHubView,
  HardwareView,
  HubView,
  PermissionOutcome,
  SessionMode,
  SessionView,
  UptimeKumaView,
} from '../../src/shared/protocol.js';
import type { Texts } from './i18n.ts';
import type { IconName } from './icons.ts';
import { mcpName } from './naming.ts';
import { ago, elapsed } from './time.ts';

/** Without judgement, good, a note, attention, an error. */
export type Tone = 'neutral' | 'success' | 'info' | 'warning' | 'danger';

export interface State {
  tone: Tone;
  /** Neutral states may go without an icon. */
  icon: IconName | null;
  text: string;
}

/**
 * An error the user can fix: what happened, and how to fix it (commands in backticks). Shown as an alert,
 * an error unless it only needs attention (`tone: 'warning'`) or is a note (`tone: 'info'`).
 */
export interface Problem {
  title: string;
  fix: string;
  tone?: 'warning' | 'info';
}

const TONE_ICON: Record<Exclude<Tone, 'neutral'>, IconName> = {
  success: 'check-circle',
  info: 'info-circle',
  warning: 'exclamation-triangle',
  danger: 'exclamation-circle',
};

export function state(tone: Tone, text: string, neutralIcon: IconName | null = null): State {
  return { tone, icon: tone === 'neutral' ? neutralIcon : TONE_ICON[tone], text };
}

/** A compaction prepared in the background is over at once; only one that takes longer than this is worth a word. */
const COMPACTING_SHOWN_AFTER_MS = 2_000;

/** Whether a session's row says that its context is being compacted. What waits for somebody goes before it. */
export function compacts(session: Pick<SessionView, 'status' | 'compacting'>, now: number): boolean {
  if (session.status === 'permission' || session.status === 'waiting' || session.status === 'ended') return false;
  return session.compacting !== null && now - session.compacting >= COMPACTING_SHOWN_AFTER_MS;
}

const STATUS_ICON: Record<'working' | 'done' | 'unknown' | 'ended', IconName> = {
  working: 'pending',
  done: 'check',
  // Remembered from before the hub started.
  unknown: 'history',
  ended: 'stop-circle',
};

/** A tool's name longer than this is cut in a label, which would push out the session's name; its details have all of it. */
const MAX_TOOL = 32;

/** What a session waits for in the app, also where that stands in the waiting column. */
export function waitingState(session: Pick<SessionView, 'waitingFor' | 'denied'>, texts: Texts): State {
  const { waitingFor, denied } = session;
  if (waitingFor === 'blocked' && denied) {
    // Of an MCP tool its own name is enough here; its server stands in the session's details.
    const tool = [...(mcpName(denied.name)?.name || denied.name)];
    return state('info', texts.blockedAt(tool.length > MAX_TOOL ? `${tool.slice(0, MAX_TOOL - 1).join('')}…` : tool.join('')));
  }
  return state('info', texts.waitingFor[waitingFor ?? 'question']);
}

/**
 * What a session's row says about its state. In colour only what is for somebody: a request, an answer, a turn
 * that ended at an error or is newly done, until somebody looked (`isNew`, seen.ts). What works, is done, was stopped
 * or ended stays without judgement, each with an icon of its own, as the row has no word; so does an error once it is
 * known. A turn that is done says how it ended, when there is more to say.
 */
export function sessionState(session: Pick<SessionView, 'status' | 'waitingFor' | 'denied' | 'stopped' | 'failed' | 'background'>, isNew: boolean, texts: Texts): State {
  const { status } = session;
  if (status === 'waiting') return waitingState(session, texts);
  if (status === 'permission') return state('warning', texts.waitingFor.permission);
  if (status === 'done' && session.failed) return isNew ? state('danger', texts.failures[session.failed]) : state('neutral', texts.failures[session.failed], 'ban');
  if (isNew) return state('success', texts.newlyDone);
  if (status === 'done' && session.stopped) return state('neutral', texts.stopped, 'stop');
  if (status === 'done' && session.background > 0) return state('neutral', texts.stillRunning, 'clock');
  return state('neutral', texts.status[status], STATUS_ICON[status]);
}

/**
 * How a session handles permissions, in its row: only for the mode that runs everything unchecked, with an open lock,
 * as the triangle there means a request. The other modes stand in its details alone; the user chose them, and
 * what is always there says nothing.
 */
export function modeState(mode: SessionMode | null, texts: Texts): State | null {
  return mode === 'bypassPermissions' ? { tone: 'warning', icon: 'lock-open', text: texts.modes[mode].short } : null;
}

/** What a card asks for when it is a question: never to be taken for a permission. */
export function questionState(texts: Texts): State {
  return state('info', texts.question);
}

/**
 * What an answer means for what the agent may do, below its questions. Where the agent asks first, it allows
 * nothing by itself; the mode is the one last seen, and the note says which. In auto mode the agent's own check decides on tool calls, and an answer may count as
 * consent; in the other modes that pass Stellwerk by, the agent can act on it without asking again.
 */
export function answerNote(mode: SessionMode | null, texts: Texts): State {
  if (mode === 'auto') return state('warning', texts.answerNote.auto);
  if (mode === 'default' || mode === 'plan') return state('neutral', texts.answerNote.asks(texts.modes[mode].short));
  return state('warning', texts.answerNote.free);
}

/**
 * Passed is good, failed an error; running and no runs at all carry no judgement yet. Running has the
 * hourglass, since the icon stands alone in the list; no runs leave the place empty.
 */
const CHECKS_TONE: Record<ChecksState, Tone> = {
  passing: 'success',
  failing: 'danger',
  pending: 'neutral',
  none: 'neutral',
};

export function checksState(checks: ChecksState, texts: Texts): State {
  return state(CHECKS_TONE[checks], texts.checks[checks], checks === 'pending' ? 'pending' : null);
}

/** Disconnected is an error with a way to fix it; connected is the normal case and says nothing. */
export function hubState(connected: boolean, texts: Texts, signedIn = true): Problem | null {
  if (!signedIn) return { title: texts.notSignedIn, fix: texts.notSignedInFix };
  return connected ? null : { title: texts.hubDisconnected, fix: texts.hubDisconnectedFix };
}

/** From this age on the values of a source are overdue, and its line says how old they are. */
export const GITHUB_OVERDUE_MS = 15 * 60_000;
export const KUMA_OVERDUE_MS = 5 * 60_000;

/**
 * The GitHub line at the foot of the "waiting for you" column: what failed and how to fix it, or that the
 * list is overdue. Null while all is well, and without a token.
 */
export function githubLine(github: GitHubView | null, now: number, texts: Texts): string | Problem | null {
  if (!github) return null;
  if (github.problem) return { title: texts.github.problem[github.problem], fix: texts.github.fix[github.problem] };
  if (github.syncedAt === null) return texts.github.asking;
  return now - github.syncedAt < GITHUB_OVERDUE_MS ? null : texts.github.synced(ago(now - github.syncedAt, texts));
}

/**
 * The line below the hardware rows: asking, or why there are no values and how to fix it. Null when the
 * values are there.
 */
export function hardwareLine(hardware: HardwareView | null, texts: Texts): string | Problem | null {
  if (!hardware || hardware.values) return null;
  if (hardware.starting) return texts.hardware.starting;
  if (hardware.problem) return { title: texts.hardware.problem[hardware.problem], fix: texts.hardware.fix[hardware.problem] };
  return texts.hardware.asking;
}

/** A failing monitor: down is an error, pending (Uptime Kuma tries again before it says down) needs attention. */
export function monitorState(status: FailingMonitor['status'], texts: Texts): State {
  return state(status === 'down' ? 'danger' : 'warning', texts.monitorStatus[status]);
}

/** How long a monitor fails, as far as the hub saw it: "for 4 min"; nothing when it does not know. */
export function failingFor(monitor: FailingMonitor, now: number, texts: Texts): string {
  if (monitor.since === null) return '';
  const time = elapsed(now - monitor.since, texts);
  return time === texts.now ? time : texts.since(time);
}

/**
 * The line below the monitors: what failed and how to fix it, or that Uptime Kuma's answer is overdue. Null
 * while all is well, and when Uptime Kuma is not set up.
 */
export function uptimeKumaLine(kuma: UptimeKumaView | null, now: number, texts: Texts): string | Problem | null {
  if (!kuma) return null;
  if (kuma.problem) return { title: texts.uptimeKuma.problem[kuma.problem], fix: texts.uptimeKuma.fix[kuma.problem] };
  if (kuma.updatedAt === null) return texts.uptimeKuma.asking;
  return now - kuma.updatedAt < KUMA_OVERDUE_MS ? null : texts.uptimeKuma.synced(ago(now - kuma.updatedAt, texts));
}

/**
 * A hint that the hub turned requests away, so that its log gets a look: how many, when and why the last.
 * Needs attention, no more; gone an hour after the last one. Null when there is nothing to say.
 */
export function rejectedLine(hub: HubView | null, now: number, texts: Texts): Problem | null {
  const rejected = hub?.rejected ?? null;
  if (rejected === null || now >= rejected.until) return null;
  return {
    tone: 'warning',
    title: texts.rejected.title(rejected.count),
    fix: texts.rejected.detail(ago(now - rejected.lastAt, texts), texts.rejected.reasons[rejected.reason]),
  };
}

/**
 * How a request ended, in the list of the last decisions: allowed is good, denied a stop; the rest went
 * to the app, or nobody decided.
 */
const OUTCOME_TONE: Record<PermissionOutcome, Tone> = {
  allowed: 'success',
  denied: 'danger',
  'decided-in-app': 'info',
  'handed-to-app': 'neutral',
  'timed-out': 'warning',
  aborted: 'neutral',
  'answer-sent': 'info',
  answered: 'success',
  'answer-unconfirmed': 'warning',
};

export function decisionState(outcome: PermissionOutcome, texts: Texts): State {
  return state(OUTCOME_TONE[outcome], texts.decided[outcome]);
}

/** A reminder that the raw hook log is on: it holds prompts and code. */
export function rawLogLine(hub: HubView | null, texts: Texts): Problem | null {
  return hub?.rawLog ? { tone: 'warning', title: texts.rawLog.title, fix: texts.rawLog.fix } : null;
}

/** A note that a newer release of Stellwerk is out, and how to set it up. */
/** The LibreHardwareMonitor set up is older than the pinned one: a note, as for a newer release. */
export function hardwareDueLine(hub: HubView | null, texts: Texts): Problem | null {
  const version = hub?.hardwareDue ?? null;
  return version === null ? null : { tone: 'info', title: texts.hardwareDue.title(version), fix: texts.hardwareDue.fix };
}

export function newReleaseLine(hub: HubView | null, texts: Texts): Problem | null {
  const version = hub?.newRelease ?? null;
  return version === null ? null : { tone: 'info', title: texts.newRelease.title(version), fix: texts.newRelease.fix(version) };
}

/** Splits a text at its backticks: what stands between them is a command, the rest plain text. */
export function splitCode(text: string): Array<{ text: string; code: boolean }> {
  return text
    .split('`')
    .map((part, i) => ({ text: part, code: i % 2 === 1 }))
    .filter((part) => part.text !== '');
}
