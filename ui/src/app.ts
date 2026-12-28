// Stellwerk's display: connects to the hub, shows the sessions, what waits for the user (permission
// requests, answers due in the app), the open pull requests, Uptime Kuma's monitors, the hardware values, the
// usage of the plans' limits, and sends decisions. A second page, a swipe away, shows
// the calendars and the tasks; something new that waits takes the display back to the first. Everything goes
// over the one WebSocket to the hub that served the page. When that hub serves a newer display after an
// update, the page loads itself again.
//
// SPDX-License-Identifier: Apache-2.0

import type { AnswerMessage, Decision, OpenMessage, ServerMessage, SessionView, StateMessage } from '../../src/shared/protocol.js';
import { AgentItems, renderAgents } from './agents.ts';
import { issueKey, renderCalendar } from './calendar.ts';
import { renderDecisions } from './decisions.ts';
import { renderAnswers } from './answers.ts';
import { newReminders, waitingForAnswer, waitingLongest } from './due.ts';
import { alert, byId, el, fadeWhileMore, icon, label } from './dom.ts';
import { TimedFold } from './fold.ts';
import { renderHardware, renderPlans } from './hardware.ts';
import { pickTexts } from './i18n.ts';
import { renderMonitors } from './monitors.ts';
import { countsOf, inOrder } from './order.ts';
import { UPDATES_KEY, pullKey, renderPulls, renderPullsToggle } from './pulls.ts';
import { tellApart } from './naming.ts';
import { Pages } from './pages.ts';
import { Home, pagesOf, waitingKeys } from './paging.ts';
import { QueueView } from './queue.ts';
import { Rest, chimeLoudness, inNight, restAfter, watched } from './quiet.ts';
import { splitResting } from './resting.ts';
import { Seen } from './seen.ts';
import { TapList } from './taps.ts';
import { shouldReload } from './reload.ts';
import {
  githubLine,
  hardwareLine,
  hubState,
  newReleaseLine,
  hardwareDueLine,
  rawLogLine,
  rejectedLine,
  uptimeKumaLine,
  type Problem,
  type State,
} from './states.ts';
import { clock, elapsed } from './time.ts';

const WS_PROTOCOL = 'stellwerk.v1';
const WS_SESSION_PREFIX = 'stellwerk.session.';
const TOAST_MS = 3000;
/** Long enough for the slowest app to show what a tap opened. */
const OPENING_TOAST_MS = 6000;
/** sessionStorage: the hub build a reload was last tried for. */
const RELOAD_KEY = 'stellwerk-reloaded-for';

const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? '';
/** sessionStorage: the page token, kept for the hub's origin only (other ports are other origins). */
const SESSION_KEY = 'stellwerk-session';
/** sessionStorage: the finished turns somebody looked at (seen.ts). */
const SEEN_KEY = 'stellwerk-seen';
const sessionToken = keepSessionToken(meta('stellwerk-session'));
const pageBuild = meta('stellwerk-build');
const scale = Number(meta('stellwerk-scale')) || 1;
document.documentElement.style.setProperty('--stellwerk-scale', String(scale));

// ?lang=en or ?lang=de picks the language; otherwise it follows the system.
const chosen = new URLSearchParams(location.search).get('lang');
const { lang, texts } = pickTexts(chosen ? [chosen] : navigator.languages);
document.documentElement.lang = lang;
for (const node of document.querySelectorAll<HTMLElement>('[data-text]')) {
  const value = texts[node.dataset.text as keyof typeof texts];
  if (typeof value === 'string') node.textContent = value;
}

const queue = new QueueView(byId('queue'), texts, decide, answer, () => toast(texts.tooSoon));
const agents = byId<HTMLUListElement>('agents');
const agentsEmpty = byId('agents-empty');
const agentsCount = byId('agents-count');
/** The line at the foot of the agents column behind which the sessions at rest wait (resting.ts). */
const restingLine = new TimedFold();
/** The open requests that have reminded already, each once. */
const reminded = new Set<string>();
const restingItem = el('li', 'resting');
const restingButton = el('button', 'fold-line');
/** The sessions' elements, and whose details a tap opened. */
const agentItems = new AgentItems();
const toggleDetails = (id: string) => {
  if (!agentItems.open.delete(id)) agentItems.open.add(id);
  seen.look(sessionOf(id));
  tick();
};
/** Which sessions are newly done: kept in this tab's storage, so a reload does not lose it. */
const seen = new Seen({
  read: () => {
    try {
      return sessionStorage.getItem(SEEN_KEY);
    } catch {
      return null;
    }
  },
  write: (value) => {
    try {
      sessionStorage.setItem(SEEN_KEY, value);
    } catch {}
  },
});
const sessionOf = (id: string) => state?.sessions.find((s) => s.id === id);
/**
 * The last decisions at the foot of the waiting column, folded until a tap opens them; open, they close by
 * themselves a while after the last touch, and at once when a new request comes, so it is not hidden.
 */
const decisionsParts = { button: byId<HTMLButtonElement>('decisions-toggle'), list: byId<HTMLUListElement>('decisions-list') };
const decisionsLine = new TimedFold();
/** The pull requests stand behind such a line too while a card waits; only one of the two lists is open. */
const pullsButton = byId<HTMLButtonElement>('pulls-toggle');
const pullsLine = new TimedFold();
/** Whether one of them lay over the cards at the last tick. */
let coveredCards = false;
restingButton.type = 'button';
restingItem.append(restingButton);
const answers = byId<HTMLUListElement>('answers');
/** A tap on a session waiting for an answer opens it in its app. */
const answerTaps = new TapList((id) => openTarget({ session: id }));
const answersSection = byId('answers-section');
const pulls = byId<HTMLUListElement>('pulls');
/** A tap on a failing monitor opens its page in Uptime Kuma, in the default browser. */
const monitorTaps = {
  down: new TapList((id) => openTarget({ monitor: id })),
  pending: new TapList((id) => openTarget({ monitor: id })),
};
/**
 * The line of Dependabot's updates (updates.ts): open after a tap, closed again a while after the last touch.
 */
const updatesLine = new TimedFold();
/** A tap on a pull request opens it in the default browser; one on the updates line opens or closes it. */
const pullTaps = new TapList((key) => {
  if (key === UPDATES_KEY) {
    updatesLine.toggle(Date.now() + clockOffset);
    tick();
    return;
  }
  const pr = state?.pullRequests.find((p) => pullKey(p) === key);
  if (pr) openTarget({ repo: pr.repo, number: pr.number });
});
const pullsSection = byId('pulls-section');
const pullsCount = byId('pulls-count');
/** The pages a swipe goes between; something new that waits takes the display back to the first. */
const pages = new Pages(byId('pages'), byId('page-tabs'), { agents: byId('page-agents'), calendar: byId('page-calendar') });
const home = new Home();
/** A tap on an issue assigned to me opens it in the default browser. */
const issueTaps = new TapList((key) => {
  const issue = state?.issues?.find((i) => issueKey(i) === key);
  if (issue) openTarget({ repo: issue.repo, issue: issue.number });
});
const calendarParts = {
  nowNext: byId('now-next'),
  agenda: byId('agenda'),
  agendaEmpty: byId('agenda-empty'),
  calendarState: byId('calendar-state'),
  tasksCount: byId('tasks-count'),
  issuesSection: byId('issues-section'),
  issues: byId<HTMLUListElement>('issues'),
  lists: byId('task-lists'),
  tasksEmpty: byId('tasks-empty'),
  tasksState: byId('tasks-state'),
};
const tasksNode = byId('tasks');
const githubState = byId('github-state');
const hardwareSection = byId('hardware');
const gauges = byId('gauges');
const hardwareState = byId('hardware-state');
const plansNode = byId('plans');
const statusDetails = byId('status-details');
const monitorsNode = byId('monitors');
const monitorsCount = byId('monitors-count');
const monitorNodes = { down: byId('monitors-down'), pending: byId('monitors-pending'), ok: byId('monitors-ok') };
const monitorsState = byId('monitors-state');
const waitingCount = byId('waiting-count');
const waitingList = byId('waiting-list');
const waitingEmpty = byId('waiting-empty');
const clockNode = byId('clock');
const hubNode = byId('hub-state');
const rejectedState = byId('rejected-state');
const rawLogState = byId('raw-log-state');
const newReleaseState = byId('new-release-state');
const hardwareDueState = byId('hardware-due-state');
const toastNode = byId('toast');

let state: StateMessage | null = null;
/** The hub's clock minus ours; both run on the same machine, so this stays near zero. */
let clockOffset = 0;
let socket: WebSocket | null = null;
let connected = false;
let attempts = 0;
let toastTimer: number | undefined;
let audio: AudioContext | null = null;
const rest = new Rest(Date.now());
/** The tap that woke the resting display: its click does nothing. */
let swallowClick = false;
/** Whether the display rested at the last tick: going to rest takes it back to the first page. */
let wasResting = false;

byId('all-clear-icon').append(icon('check-circle'));

/**
 * The page token is in the page only as the answer to the start file's sign-in. The display keeps it in
 * this tab's storage, which the browser keeps apart per origin, port included, and sends it only in the
 * WebSocket handshake to its own hub; no cookie, so no other service on this computer gets it. A page
 * loaded at the address alone (a reload, a new build) takes it from there.
 */
function keepSessionToken(fromPage: string): string {
  if (fromPage) {
    try {
      sessionStorage.setItem(SESSION_KEY, fromPage);
    } catch {}
    // The sign-in answered the POST to /login; the display lives at /, so a reload does not post again.
    if (location.pathname !== '/') history.replaceState(null, '', '/');
    return fromPage;
  }
  try {
    return sessionStorage.getItem(SESSION_KEY) ?? '';
  } catch {
    return '';
  }
}

function connect(): void {
  // Not signed in: nothing to connect with; the status column says how to open the display.
  if (!sessionToken) return;
  const ws = new WebSocket(`ws://${location.host}/ws`, [WS_PROTOCOL, WS_SESSION_PREFIX + sessionToken]);
  socket = ws;
  ws.addEventListener('open', () => {
    connected = true;
    attempts = 0;
    render();
  });
  ws.addEventListener('message', (event) => onMessage(JSON.parse(String(event.data)) as ServerMessage));
  ws.addEventListener('close', () => {
    connected = false;
    socket = null;
    render();
    window.setTimeout(connect, Math.min(5000, 500 * 2 ** attempts++));
  });
}

function onMessage(message: ServerMessage): void {
  if (message.type === 'state') {
    if (reloadForNewBuild(message.hub.build)) return;
    clockOffset = message.now - Date.now();
    state = message;
    seen.update(message.sessions);
    const added = render();
    if (added.length > 0) chimeAt(Date.now() + clockOffset);
  } else if (message.type === 'decision-result' && !message.ok) {
    queue.release(message.id);
    toast(message.reason === 'already-decided' ? texts.alreadyDecided : message.reason === 'invalid' ? texts.notTaken : texts.notOpen);
  } else if (message.type === 'open-result') {
    // Where it opens, at once: an app may take a few seconds to show it, and a second tap would open it twice.
    if (message.ok && message.opened) toast(texts.opening[message.opened], OPENING_TOAST_MS);
    else if (!message.ok && message.reason !== 'busy') toast(message.reason === 'unknown' ? texts.openUnknown : texts.openFailed);
  }
}

/** Loads the page again when the hub serves another build of the display; true if it does. */
function reloadForNewBuild(hubBuild: string): boolean {
  let tried: string | null = null;
  // Without storage there is no limit on the tries; the hub sends no-store, so a reload brings the new page.
  try {
    tried = sessionStorage.getItem(RELOAD_KEY);
  } catch {}
  if (!shouldReload(pageBuild, hubBuild, tried)) return false;
  try {
    sessionStorage.setItem(RELOAD_KEY, hubBuild);
  } catch {}
  location.reload();
  return true;
}

/** Asks the hub to open a session in its app or a pull request in the browser; it builds the link itself. */
function openTarget(target: OpenMessage['target']): void {
  if ('session' in target) seen.look(sessionOf(target.session));
  socket?.send(JSON.stringify({ type: 'open', target } satisfies OpenMessage));
}

function decide(id: string, decision: Decision): void {
  socket?.send(JSON.stringify({ type: 'decide', id, decision }));
}

function answer(id: string, choices: number[][]): void {
  socket?.send(JSON.stringify({ type: 'answer', id, choices } satisfies AnswerMessage));
}

/** Draws everything from the last state; returns the ids of new open requests. */
function render(): string[] {
  const added = queue.update(state?.permissions ?? [], connected, tellApart(state?.sessions ?? [], Date.now() + clockOffset, texts));
  if (added.length > 0) {
    decisionsLine.close();
    pullsLine.close();
  }
  tick();
  return added;
}

/** While the hub is away, what it last said about a problem elsewhere is old news; its own alert shows instead. */
const current = <T>(line: T): T | null => (connected || typeof line === 'string' ? line : null);

/** Everything that changes with time alone. */
function tick(): void {
  const now = Date.now() + clockOffset;
  queue.tick(now, state?.hub.remindAfterMs ?? 0);
  // A request that waits long reminds once more with the tones, when sound is on.
  if (newReminders(state?.permissions ?? [], state?.hub.remindAfterMs ?? 0, now, reminded).length > 0) chimeAt(now);
  const isNew = (session: SessionView) => seen.isNew(session);
  const sessions = inOrder(state?.sessions ?? [], isNew);
  const extras = tellApart(sessions, now, texts);
  renderAgents(agents, splitResting(sessions, now, isNew), { item: restingItem, button: restingButton, open: restingLine.isOpen(now) }, { items: agentItems, toggle: toggleDetails, open: (id) => openTarget({ session: id }), isNew, extras }, now, texts);
  // With the line's button in it, the browser no longer makes the list a tab stop by itself.
  markScrolling(agents);
  agentsEmpty.hidden = sessions.length > 0;
  agentsCount.textContent = texts.agentsSummary(countsOf(sessions, isNew));

  const due = waitingForAnswer(sessions);
  const permissions = state?.permissions ?? [];
  const waiting = queue.openCount() + due.length;
  const longest = waitingLongest(permissions, due);
  const waited = longest === null ? texts.now : elapsed(now - longest, texts);
  waitingCount.textContent = waiting > 0 ? texts.waitingSummary(waiting, waited === texts.now ? null : waited) : '';
  // Everything around the cards that can change their height or place, so none takes a tap meant for what was there.
  const pullRequests = state?.pullRequests ?? [];
  const cards = permissions.length > 0;
  if (!cards || pullRequests.length === 0) pullsLine.close();
  const pullsOpen = pullsLine.isOpen(now);
  const decisionsOpen = decisionsLine.isOpen(now);
  queue.changing(() => {
    renderAnswers(answers, answerTaps, due, extras, now, texts);
    answersSection.hidden = due.length === 0;
    waitingEmpty.hidden = cards || due.length > 0;
    // While a card waits it has the column: the pull requests make way behind their line.
    pullsButton.hidden = !cards || pullRequests.length === 0;
    renderPullsToggle(pullsButton, pullRequests, pullsOpen, texts);
    pullsSection.classList.toggle('pulls--over', cards);
    pullsSection.hidden = pullRequests.length === 0 || (cards && !pullsOpen);
    renderPulls(pulls, pullTaps, pullRequests, updatesLine.isOpen(now), now, texts);
    pullsCount.textContent = cards ? '' : String(pullRequests.length);
    renderDecisions(decisionsParts, state?.decisions ?? [], decisionsOpen, now, texts);
    // While the hub is away, its last problems with GitHub are old news: only its own alert shows.
    showOrHide(githubState, current(githubLine(state?.github ?? null, now, texts)));
  });
  queue.look();
  fadeWhileMore(waitingList, 'waiting--more');
  markScrolling(pulls, 'pulls__list--more');
  // Folded, by a new request or after a while, an open list uncovers the cards it lay over.
  const covers = pullsOpen || decisionsOpen;
  if (coveredCards && !covers) queue.moved();
  coveredCards = covers;

  // The pages: the first one's tab carries how much waits there; something new that waits goes back to it.
  pages.show(pagesOf(state), texts.pages, queue.openCount() + due.length);
  if (home.update(waitingKeys(state))) {
    pages.home();
    queue.moved();
  }
  renderCalendar(calendarParts, state?.calendar ?? null, state?.issues ?? null, state?.github?.issuesProblem ?? null, issueTaps, now, texts);
  markScrolling(calendarParts.agenda, 'agenda--more');
  markScrolling(tasksNode, 'tasks--more');
  clockNode.textContent = clock(now);
  showOrHide(hubNode, hubState(connected, texts, sessionToken !== ''));
  // What the hub turned away and whether its raw log is on: hints to look at its log, while it is here.
  const hub = connected ? (state?.hub ?? null) : null;
  showOrHide(rejectedState, rejectedLine(hub, now, texts));
  showOrHide(rawLogState, rawLogLine(hub, texts));
  showOrHide(newReleaseState, newReleaseLine(hub, texts));
  showOrHide(hardwareDueState, hardwareDueLine(hub, texts));
  const hardware = state?.hardware ?? null;
  hardwareSection.hidden = hardware === null;
  renderHardware(gauges, hardware, texts);
  showOrHide(hardwareState, current(hardwareLine(hardware, texts)));
  const plans = state?.plans ?? [];
  plansNode.hidden = plans.length === 0;
  renderPlans(plansNode, plans, now, texts);

  // Uptime Kuma's monitors; while the hub is away they are old news too.
  const kuma = connected ? (state?.uptimeKuma ?? null) : null;
  monitorsNode.hidden = kuma === null;
  const failing = renderMonitors(monitorNodes, monitorTaps, kuma, now, texts);
  monitorsCount.textContent = failing > 1 ? texts.monitorsFailing(failing) : '';
  showOrHide(monitorsState, uptimeKumaLine(kuma, now, texts));
  markScrolling(statusDetails, 'status-details--more');

  // At rest after a while with nothing new and no open request: dimmed; at night sooner and darker (quiet.ts).
  const atNight = nightAt(now);
  const resting = rest.update(watched(state, connected), restAfter(state?.hub.quietAfterMs ?? 0, atNight), now);
  document.body.classList.toggle('quiet', resting);
  document.body.classList.toggle('night', resting && atNight);
  if (resting && !wasResting) pages.home();
  wasResting = resting;
}

/**
 * A list that holds more than fits only now and then (the pull requests; the status column's hints, monitors and
 * gauges): it scrolls, its bottom fades out while more is below, and the keyboard can reach it only while there is
 * something to scroll.
 */
function markScrolling(node: HTMLElement, className?: string): void {
  if (className) fadeWhileMore(node, className);
  const scrolls = node.scrollHeight - node.clientHeight > 4;
  // For the stylesheet: room between the text and the scroll bar, only while there is one.
  node.toggleAttribute('data-scrolls', scrolls);
  if (scrolls !== node.hasAttribute('tabindex')) {
    if (scrolls) node.tabIndex = 0;
    else node.removeAttribute('tabindex');
  }
}

/**
 * Puts plain text, a state (as a label with its icon) or a problem (as an alert that says how to fix it)
 * into a status line (the hub's, GitHub's, the hardware's, Uptime Kuma's), when it changed.
 */
function show(node: HTMLElement, content: string | State | Problem): void {
  const key = JSON.stringify(content);
  if (node.dataset.shown === key) return;
  node.dataset.shown = key;
  node.replaceChildren(typeof content === 'string' ? content : 'fix' in content ? alert(content) : label(content));
}

function showOrHide(node: HTMLElement, content: string | State | Problem | null): void {
  node.hidden = content === null;
  if (content !== null) show(node, content);
}

function toast(text: string, ms = TOAST_MS): void {
  toastNode.replaceChildren(icon('info-circle'), text);
  toastNode.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastNode.hidden = true), ms);
}

/** Whether it is night by the display's clock, as the hub set it up. */
function nightAt(now: number): boolean {
  const local = new Date(now);
  return inNight(state?.hub.night ?? null, local.getHours() * 60 + local.getMinutes());
}

/** The tones, when the configuration turns sound on; at night quieter or none, as set up (quiet.ts). */
function chimeAt(now: number): void {
  const loudness = chimeLoudness(state?.hub.sound ?? false, state?.hub.nightSound ?? 'quiet', nightAt(now));
  if (loudness > 0) chime(loudness);
}

/** Two soft tones for a new request, at a share of their full loudness. */
function chime(loudness: number): void {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') void audio.resume();
  const start = audio.currentTime;
  [660, 880].forEach((frequency, i) => {
    const at = start + i * 0.18;
    const tone = audio!.createOscillator();
    const gain = audio!.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.12 * loudness, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    tone.connect(gain).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.4);
  });
}

connect();
render();
window.setInterval(tick, 1000);
// What fits in the columns depends on the fonts and the window; measure again when they change.
void document.fonts.ready.then(() => tick());
window.addEventListener('resize', () => tick());
waitingList.addEventListener('scroll', () => fadeWhileMore(waitingList, 'waiting--more'), { passive: true });
pulls.addEventListener('scroll', () => markScrolling(pulls, 'pulls__list--more'), { passive: true });
decisionsParts.button.addEventListener('click', () => {
  decisionsLine.toggle(Date.now() + clockOffset);
  pullsLine.close();
  // Folded by the person's own tap, the cards below are no surprise.
  coveredCards = false;
  tick();
});
pullsButton.addEventListener('click', () => {
  pullsLine.toggle(Date.now() + clockOffset);
  decisionsLine.close();
  coveredCards = false;
  tick();
});
// Touching the open decisions keeps them open.
decisionsParts.list.addEventListener('pointerdown', () => decisionsLine.touched(Date.now() + clockOffset), { passive: true });
decisionsParts.list.addEventListener('scroll', () => decisionsLine.touched(Date.now() + clockOffset), { passive: true });
restingButton.addEventListener('click', () => {
  restingLine.toggle(Date.now() + clockOffset);
  tick();
});
// Touching the agents column keeps an open line open; the pull requests the same for their lines.
agents.addEventListener('pointerdown', () => restingLine.touched(Date.now() + clockOffset), { passive: true });
for (const type of ['pointerdown', 'scroll']) {
  pulls.addEventListener(
    type,
    () => {
      for (const line of [updatesLine, pullsLine]) line.touched(Date.now() + clockOffset);
    },
    { passive: true },
  );
}
statusDetails.addEventListener('scroll', () => markScrolling(statusDetails, 'status-details--more'), { passive: true });
calendarParts.agenda.addEventListener('scroll', () => markScrolling(calendarParts.agenda, 'agenda--more'), { passive: true });
tasksNode.addEventListener('scroll', () => markScrolling(tasksNode, 'tasks--more'), { passive: true });
// A tap on the resting display wakes it and does nothing else: the click that follows goes nowhere.
document.addEventListener(
  'pointerdown',
  (event) => {
    if (!document.body.classList.contains('quiet')) return;
    rest.wake(Date.now() + clockOffset);
    document.body.classList.remove('quiet', 'night');
    // Until the finger lifts, a swipe does not turn the page either.
    document.body.classList.add('waking');
    window.setTimeout(() => document.body.classList.remove('waking'), 3000);
    // A finger's touch is cancelled below, so it makes no click; a mouse's or pen's click is swallowed.
    if (event.pointerType !== 'touch') {
      swallowClick = true;
      window.setTimeout(() => (swallowClick = false), 1000);
    }
    event.preventDefault();
    event.stopPropagation();
  },
  { capture: true },
);
// The finger that woke it turns no page and scrolls nothing: its touch is cancelled before the browser
// scrolls with it (a pointer event cannot do that).
document.addEventListener(
  'touchstart',
  (event) => {
    if (document.body.classList.contains('waking')) event.preventDefault();
  },
  { capture: true, passive: false },
);
for (const end of ['touchend', 'touchcancel', 'pointerup']) {
  document.addEventListener(end, () => window.setTimeout(() => document.body.classList.remove('waking'), 0), { capture: true });
}
document.addEventListener(
  'click',
  (event) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  },
  { capture: true },
);
