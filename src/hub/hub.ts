// The hub: receives Claude Code's hook requests, holds permission requests until the display or the hold
// time decides, and keeps the display current over a WebSocket. It listens on 127.0.0.1 only and starts
// no programs. The display signs in with a start file only the user can read; only the answer to it
// carries the page token the WebSocket needs, so the address alone gives nobody the decisions. It asks
// only api.github.com (with a token set up), LibreHardwareMonitor on 127.0.0.1, Uptime Kuma's /metrics at
// the address set up and the links of the calendars set up (each only when set up). Besides its own files it reads only
// transcripts named in hook events. The usage of the
// plans' limits comes from the same local sources: Codex' transcripts and the desktop app's answer to a
// session that asked for it (plans.ts).
//
// SPDX-License-Identifier: Apache-2.0

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { z } from 'zod';
import type {
  Decision,
  DecisionResultMessage,
  HubView,
  NightSound,
  OpenMessage,
  OpenResultMessage,
  OpenedIn,
  PermissionOutcome,
  Provider,
  QuestionView,
  RejectionReason,
  StateMessage,
} from '../shared/protocol.js';
import { CODEX_HOOK_PATH, CURSOR_HOOK_PATH, HOOK_PATH, HOST, QUESTION_HOOK_PATH } from '../config.ts';
import { AuditLog } from './audit.ts';
import { ANSWERED_IN_APP, Board, projectName, showsNotification, type Permission } from './board.ts';
import { parseCodexInput } from './codex-input.ts';
import { CodexProjects } from './codex-projects.ts';
import { ContextReader } from './context.ts';
import { parseCursorInput } from './cursor-input.ts';
import { Decisions, decisionWhat } from './decisions.ts';
import { CalendarWatcher, type CalendarSource } from './calendar.ts';
import { GitHubWatcher, newerRelease } from './github.ts';
import { HardwareWatcher, type HardwareTask } from './hardware.ts';
import { UptimeKumaWatcher } from './kuma.ts';
import { isOther, parseHookInput, type HookEvent, type PermissionRequestEvent } from './hook-input.ts';
import { APP_SESSION, isOpenableLink, issueLink, monitorLink, openWithSystem, pullLink, sessionLink, T3_ID, type T3Code } from './links.ts';
import { PlanBook, claudePlanOfHook, claudeWindowOfHook } from './plans.ts';
import { QUESTION_TOOL, answersOf, questionsOf } from './questions.ts';
import { SessionFile } from './sessions.ts';
import { displayBuild, loadIndexTemplate, loadStaticFiles, renderIndex } from './static-files.ts';

export const MAX_BODY_BYTES = 1024 * 1024;
export const MAX_OPEN_PERMISSIONS = 20;
/** Questions stand for minutes, so they are counted on their own and never keep a permission off the display. */
export const MAX_OPEN_QUESTIONS = 10;
export const MAX_OPEN_QUESTIONS_PER_SESSION = 3;
export const DENY_MESSAGE = 'Denied via Stellwerk';
export const WS_PATH = '/ws';
export const WS_PROTOCOL = 'stellwerk.v1';
/** The display proves it was served by this hub with a second subprotocol: this prefix plus the page's token. */
export const WS_SESSION_PREFIX = 'stellwerk.session.';
const MAX_WS_MESSAGE_BYTES = 4096;
/**
 * The display signs in once: a start file only the user can read posts a key here, and only the answer
 * carries the page token, which the WebSocket needs. The display keeps it in storage of the hub's origin;
 * there is no cookie, since cookies are sent to every port of 127.0.0.1, and with them to other services.
 */
export const DISPLAY_LOGIN_PATH = '/login';
const MAX_LOGIN_BYTES = 1024;
const SWEEP_INTERVAL_MS = 1000;
/** Claude Code runs the question tool within moments of the answer; without a word by then it is not sure. */
const CONFIRM_MS = 5_000;
const BROADCAST_DELAY_MS = 50;
/** A repeated rejection for the same reason is logged at most this often. */
export const REJECTION_LOG_INTERVAL_MS = 60_000;
/** At most this many kinds of unshown prompts are named in the log per run. */
const MAX_NOTED = 100;
/** The display mentions rejections until an hour after the last one. */
export const REJECTION_HINT_MS = 60 * 60_000;

/** Each kind of rejection the log names, and the reason the display gives for it. */
const REJECTION_REASONS = {
  'no token': 'token',
  'no token (codex)': 'token',
  'no token (cursor)': 'token',
  'wrong token': 'token',
  'wrong token (codex)': 'token',
  'wrong token (cursor)': 'token',
  'content type': 'hook-data',
  'hook method': 'hook-data',
  'too large': 'hook-data',
  json: 'hook-data',
  'hook input': 'hook-data',
  'codex input': 'hook-data',
  'cursor input': 'hook-data',
  'foreign host': 'foreign',
  'foreign origin': 'foreign',
  'request target': 'foreign',
  'display path': 'foreign',
  'display sign-in': 'display',
  'page token': 'display',
  'display message': 'display',
} as const satisfies Record<string, RejectionReason>;

type RejectionKey = keyof typeof REJECTION_REASONS;

/** Where each agent's hooks arrive. */
const HOOK_PROVIDERS: ReadonlyMap<string, Provider> = new Map([
  [HOOK_PATH, 'claude'],
  [QUESTION_HOOK_PATH, 'claude'],
  [CODEX_HOOK_PATH, 'codex'],
  [CURSOR_HOOK_PATH, 'cursor'],
]);

/** What a hook request without a good token is called in the log, and what to do about it. */
const TOKEN_TROUBLE = {
  claude: {
    none: { key: 'no token', message: 'hook request without a token (401). Run "stellwerk hooks install", which writes it into the hooks.' },
    wrong: { key: 'wrong token', message: 'hook request with a wrong token (401). If the token file was renewed, run "stellwerk hooks install" again.' },
  },
  codex: {
    none: { key: 'no token (codex)', message: 'Codex hook request without a token (401). Is the token file there? Run "stellwerk serve" once.' },
    wrong: { key: 'wrong token (codex)', message: 'Codex hook request with a wrong token (401). The forwarder reads the token file; restart the hub.' },
  },
  cursor: {
    none: { key: 'no token (cursor)', message: 'Cursor hook request without a token (401). Is the token file there? Run "stellwerk serve" once.' },
    wrong: { key: 'wrong token (cursor)', message: 'Cursor hook request with a wrong token (401). The forwarder reads the token file; restart the hub.' },
  },
} as const satisfies Record<Provider, Record<'none' | 'wrong', { key: RejectionKey; message: string }>>;

export interface HubOptions {
  /** 0 picks a free port (tests). */
  port: number;
  /** The secret of the token file. The hooks carry one derived from it (hookToken), the display's key is another. */
  token: string;
  holdMs: number;
  /**
   * Hold time for Codex requests; shorter, since the Codex app shows its own card only after the hook.
   * Defaults to holdMs.
   */
  codexHoldMs?: number;
  /** Hold time for Claude's questions, which come through a hook of their own. Defaults to holdMs. */
  questionHoldMs?: number;
  /** How a tap opens a thread of T3 Code (`stellwerk t3code install`); null: not set up. */
  t3Code?: T3Code | null;
  /** How long an answer sent may stay without Claude Code's confirmation (tests). */
  confirmMs?: number;
  scale: number;
  /** Stellwerk's version, named in the display's signature. */
  version: string;
  /** The pinned LibreHardwareMonitor, when the one set up is older (HubView.hardwareDue). */
  hardwareDue?: string | null;
  sound: boolean;
  /** The display dims after this long without anything new (config quietAfterMinutes); 0 or none: never. */
  quietAfterMs?: number;
  /** An open request reminds after this long (config remindAfterSeconds); 0 or none: never. */
  remindAfterMs?: number;
  /** The night in minutes of the day (config nightFrom, nightTo); null or none: no night. */
  night?: { from: number; to: number } | null;
  /** The tones at night (config nightSound); none: quieter. */
  nightSound?: NightSound;
  auditFile: string;
  /** ui/: index.html, styles, fonts. */
  uiRoot: string;
  /** dist/ui/: the compiled display modules. */
  webRoot: string;
  /** Debug: every hook body goes into this file (it holds prompts and code). */
  rawLogFile?: string | null;
  /** Debug: status hooks are never answered, as if the hub hung. */
  simulateHang?: boolean;
  /**
   * Opens a link the hub built (links.ts) with the program registered for it; by default through the system.
   * Tests and the demo record instead.
   */
  open?: (link: string) => void;
  /** Open pull requests from GitHub; the only outgoing connection, and only with a token. */
  github?: { owner: string; token: string; intervalMs: number; issues?: boolean; fetch?: typeof fetch } | null;
  /** The calendars and task lists set up with `stellwerk calendar add`: their links, nothing else. */
  calendar?: { sources: CalendarSource[]; intervalMs: number; fetch?: typeof fetch } | null;
  /** Hardware values from LibreHardwareMonitor on 127.0.0.1, with the password from its settings file. */
  /** With `task`, the hub keeps LibreHardwareMonitor running while it runs (HardwareKeeper). */
  hardware?: { settingsFile: string; intervalMs: number; fetch?: typeof fetch; task?: HardwareTask } | null;
  /**
   * The monitors of Uptime Kuma: its /metrics at the address set up, with its API key. Since when they
   * fail is remembered in `stateFile` between runs; without it, in memory only.
   */
  uptimeKuma?: { url: string; key: string; intervalMs: number; stateFile?: string | null; fetch?: typeof fetch } | null;
  /**
   * How full each session's context is: the token counts of the last answer in its transcript, read only
   * under `root` (~/.claude/projects). Windows by model from the configuration.
   */
  context?: {
    root: string;
    codexRoot?: string | null;
    /** Codex' session index, for the names of Codex sessions. */
    codexIndex?: string | null;
    windows?: Record<string, number>;
    intervalMs?: number;
  } | null;
  /** Where the hub remembers the usage of the plans' limits between runs; without it, in memory only. */
  plansFile?: string | null;
  /**
   * Where the hub remembers the sessions it shows, so they are there again after a restart (as unknown
   * until their next event); without it, in memory only.
   */
  sessionsFile?: string | null;
  /** The Codex app's state file, for the projects it files its chats under; without it, the folder shows. */
  codexStateFile?: string | null;
  /** Demo only: the display needs no sign-in. The command line never sets it. */
  openDisplay?: boolean;
  now?: () => number;
  log?: (line: string) => void;
}

/**
 * The token the hooks carry (`Authorization: Bearer …`), derived from the secret in the token file. It lets a
 * program report events and nothing else: neither the secret nor the display's key follow from it, so whoever
 * reads it in Claude Code's settings can allow nothing. codex/hook.ts repeats this.
 */
export function hookToken(token: string): string {
  return createHmac('sha256', token).update('stellwerk hook').digest('hex');
}

/** The key in the display's start file: derived from the secret in the token file, which it does not reveal. */
export function displayKey(token: string): string {
  return createHmac('sha256', token).update('stellwerk display login').digest('hex');
}

/**
 * The display's start file: a local page that posts the key to the hub, which signs the display in. The
 * key travels in the request body, never in an address; the file must be readable by the user only.
 */
export function displayStartPage(port: number, key: string): string {
  return [
    '<!doctype html>',
    '<!-- Stellwerk: signs the display in at the hub on this computer. Only you can read this file; do not pass it on. -->',
    '<html lang="en"><head><meta charset="utf-8"><title>Stellwerk</title></head><body>',
    `<form method="post" action="http://${HOST}:${port}${DISPLAY_LOGIN_PATH}">`,
    `<input type="hidden" name="key" value="${key}"><noscript><button type="submit">Stellwerk</button></noscript>`,
    '</form><script>document.forms[0].submit();</script></body></html>',
  ].join('\n');
}

export interface Hub {
  readonly port: number;
  readonly board: Board;
  /** True when dist/ui is missing, i.e. `npm run build` has not run. */
  readonly missingBuild: boolean;
  close(): Promise<void>;
}

const decideMessage = z.object({
  type: z.literal('decide'),
  id: z.string().max(100),
  decision: z.enum(['allow', 'deny', 'app']),
});
/** Numbers only: what they stand for is taken from the request the hub holds. */
const answerMessage = z.object({
  type: z.literal('answer'),
  id: z.string().max(100),
  choices: z.array(z.array(z.number().int().min(0).max(3)).max(4)).min(1).max(4),
});
const openMessage = z.object({
  type: z.literal('open'),
  target: z.union([
    z.object({ session: z.string().max(200) }).strict(),
    z.object({ repo: z.string().max(100), number: z.number().int().positive() }).strict(),
    z.object({ repo: z.string().max(100), issue: z.number().int().positive() }).strict(),
    z.object({ monitor: z.string().regex(/^[1-9][0-9]{0,9}$/) }).strict(),
  ]),
});
const clientMessage = z.discriminatedUnion('type', [decideMessage, answerMessage, openMessage]);

/** The header with the Claude desktop app's own id of a session (CLAUDE_CODE_HOST_SESSION_ID). */
export const APP_SESSION_HEADER = 'x-stellwerk-app-session';
/** T3 Code's own id of the thread a Claude session belongs to. */
export const T3_THREAD_HEADER = 'x-stellwerk-t3-thread';
/** What started Claude Code, and what T3 Code says there for the sessions it starts itself. */
export const ENTRYPOINT_HEADER = 'x-stellwerk-entrypoint';
const T3_ENTRYPOINT = 't3-code';
/** At most one link opened in this time: a tap opens one thing. */
const OPEN_EVERY_MS = 1_000;

interface Held {
  res: http.ServerResponse;
  timer: NodeJS.Timeout;
}

/**
 * Where a Claude session runs, by the id it has there; `asks`: something else shows its questions at the same time.
 * In a terminal inside T3 Code that is not known, so nobody there may have to wait for the display.
 */
type Place = ({ appSession: string } | { t3Thread: string }) & { asks: boolean };

export async function startHub(options: HubOptions): Promise<Hub> {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((line: string) => console.log(line));
  const board = new Board(options.t3Code ?? null);
  const sessionFile = new SessionFile(options.sessionsFile ?? null, log);
  const restored = board.restore(sessionFile.load(), now());
  if (restored > 0) log(`Sessions of the last run: ${restored}, shown as unknown until they report again.`);
  const audit = new AuditLog(options.auditFile);
  // The last decisions, also those of before a restart, from the end of the audit log.
  const decisions = new Decisions();
  decisions.load(options.auditFile);
  const held = new Map<string, Held>();
  /** Answers sent and not yet confirmed. */
  const confirming = new Map<string, NodeJS.Timeout>();
  const startedAt = now();
  /** When the display last had a link opened; null: never. */
  let lastOpened: number | null = null;
  // Hooks set up before 0.17.0 carry the secret itself, until `stellwerk hooks install` ran once more.
  const hookAuthorizations = [hookToken(options.token), options.token].map((token) => Buffer.from(`Bearer ${token}`));
  // Derived from the secret in the token file (which they do not reveal), so an open display reconnects after a restart.
  const sessionToken = createHmac('sha256', options.token).update('stellwerk display session').digest('hex');
  const loginKey = displayKey(options.token);
  const { files, missingBuild } = loadStaticFiles(options.uiRoot, options.webRoot);
  // The version is part of the page, so a new version alone also gives a new build.
  const template = renderIndex(loadIndexTemplate(options.uiRoot), { version: options.version });
  // An open display reloads itself when this differs from the build it was served with.
  const build = displayBuild(template, files);
  // The page with its token answers only the sign-in; the address alone gets the same page without it.
  const signedIndex = Buffer.from(renderIndex(template, { session: sessionToken, scale: String(options.scale), build }));
  const anonymousIndex = Buffer.from(renderIndex(template, { session: '', scale: String(options.scale), build }));
  let port = options.port;
  let broadcastTimer: NodeJS.Timeout | null = null;
  let closing = false;
  const rejections = new Map<string, { loggedAt: number; repeats: number }>();
  /** Rejections for the display's hint: counted since the last quiet hour. */
  let rejected: HubView['rejected'] = null;
  /** The kinds of prompts and notifications not shown that the log has named already. */
  const noted = new Set<string>();

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: Error) => {
      log(`Error: ${err.message}`);
      if (!res.headersSent) send(res, 500);
      else res.destroy();
    });
  });
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_MESSAGE_BYTES,
    perMessageDeflate: false,
    handleProtocols: (protocols) => (protocols.has(WS_PROTOCOL) ? WS_PROTOCOL : false),
  });
  server.on('upgrade', onUpgrade);
  wss.on('connection', (ws) => {
    // A broken frame or a message over the limit ends this connection (ws closes it), never the hub.
    ws.on('error', (err) => reject('display message', `display connection closed: ${err.message}`));
    ws.send(JSON.stringify(stateMessage()));
    ws.on('message', (data, isBinary) => onMessage(ws, data, isBinary));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;
  const sweepTimer = setInterval(() => {
    if (board.sweep(now())) scheduleBroadcast();
  }, SWEEP_INTERVAL_MS);
  const github = options.github
    ? new GitHubWatcher({ ...options.github, now, onChange: () => scheduleBroadcast(), log })
    : null;
  github?.start();
  const hardware = options.hardware
    ? new HardwareWatcher({ ...options.hardware, now, onChange: () => scheduleBroadcast(), log })
    : null;
  hardware?.start();
  const uptimeKuma = options.uptimeKuma
    ? new UptimeKumaWatcher({ ...options.uptimeKuma, now, onChange: () => scheduleBroadcast(), log })
    : null;
  uptimeKuma?.start();
  const calendar =
    options.calendar && options.calendar.sources.length > 0
      ? new CalendarWatcher({ ...options.calendar, now, onChange: () => scheduleBroadcast(), log })
      : null;
  calendar?.start();
  const plans = new PlanBook(options.plansFile ?? null, log);
  plans.load();
  const codexProjects = options.codexStateFile ? new CodexProjects(options.codexStateFile, now) : null;
  const context = options.context
    ? new ContextReader({
        ...options.context,
        log,
        onUsage: (sessionId, usage) => {
          // A window the user configured for the model stays; otherwise the app's or the hooks' figure counts.
          const configured = usage.model !== undefined && Object.hasOwn(options.context?.windows ?? {}, usage.model);
          if (board.setContext(sessionId, usage, configured)) scheduleBroadcast();
        },
        onCompacted: (sessionId) => {
          if (board.forgetContext(sessionId)) scheduleBroadcast();
        },
        onPlan: (plan) => {
          if (plans.offer(plan)) scheduleBroadcast();
        },
        onName: (sessionId, name) => {
          if (board.setTitle(sessionId, name)) scheduleBroadcast();
        },
        onReviewer: (sessionId, auto) => {
          if (board.setAutoReview(sessionId, auto)) scheduleBroadcast();
        },
        onTerminal: (sessionId) => {
          if (board.setTerminal(sessionId)) scheduleBroadcast();
        },
        onT3Code: (sessionId) => {
          if (board.setInT3(sessionId)) scheduleBroadcast();
        },
      })
    : null;

  // ---------- HTTP ----------

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    setSecurityHeaders(res);
    // Only our own name: a page that points its domain at 127.0.0.1 (DNS rebinding) is turned away.
    if (!allowedHost(req.headers.host)) {
      reject('foreign host', `request with the Host header ${quote(req.headers.host)} (403)`);
      return send(res, 403);
    }
    const pathname = pathOf(req.url);
    if (pathname === null) {
      reject('request target', 'request with an unreadable target (400)');
      return send(res, 400);
    }
    const provider = HOOK_PROVIDERS.get(pathname);
    if (provider) {
      if (req.method !== 'POST') {
        reject('hook method', `${quote(req.method)} request to the hook endpoint (405)`);
        return send(res, 405);
      }
      return onHook(req, res, provider, pathname === QUESTION_HOOK_PATH);
    }
    if (pathname === DISPLAY_LOGIN_PATH) return onLogin(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405);
    if (pathname === '/' || pathname === '/index.html') {
      // Without the token: a display that signed in has it in its own storage, any other page has nothing.
      return send(res, 200, options.openDisplay ? signedIndex : anonymousIndex, 'text/html; charset=utf-8');
    }
    const file = files.get(pathname);
    if (file) return send(res, 200, file.body, file.type);
    send(res, 404);
  }

  /**
   * The display's sign-in: its start file posts the key. The start file is a local page, so its origin is
   * "null"; the key authenticates, and the answer is a cookie only this hub's pages and WebSocket get.
   */
  async function onLogin(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') return send(res, 405);
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== 'null' && !allowedOrigin(origin)) {
      reject('foreign origin', `display sign-in from the origin ${quote(origin)} (403)`);
      return send(res, 403);
    }
    if (!isForm(req.headers['content-type'])) return send(res, 415);
    const raw = await readBody(req, MAX_LOGIN_BYTES);
    if (raw === null) return send(res, 413);
    const key = new URLSearchParams(raw.toString('utf8')).get('key') ?? '';
    if (!sameSecret(key, loginKey)) {
      reject('display sign-in', 'display sign-in with a wrong key; start the hub and the display again (403)');
      return send(res, 403);
    }
    // The answer is the display itself, with its page token; nothing is set that the browser would send
    // to other ports.
    send(res, 200, signedIndex, 'text/html; charset=utf-8');
  }

  async function onHook(req: http.IncomingMessage, res: http.ServerResponse, provider: Provider, onlyQuestions: boolean): Promise<void> {
    const authorization = req.headers.authorization ?? '';
    // Hooks from before 0.17.0 take the token from STELLWERK_TOKEN; unset it arrives as "Bearer " and nothing more.
    if (authorization.replace(/^Bearer\b/i, '').trim() === '') {
      reject(TOKEN_TROUBLE[provider].none.key, TOKEN_TROUBLE[provider].none.message);
      return send(res, 401);
    }
    if (!authorized(authorization)) {
      reject(TOKEN_TROUBLE[provider].wrong.key, TOKEN_TROUBLE[provider].wrong.message);
      return send(res, 401);
    }
    // application/json makes a browser ask first (CORS preflight), which the hub never answers: no web page
    // can post events here.
    if (!isJson(req.headers['content-type'])) {
      reject('content type', `hook request with the content type ${quote(req.headers['content-type'])} (415)`);
      return send(res, 415);
    }
    const raw = await readBody(req, MAX_BODY_BYTES);
    if (raw === null) {
      reject('too large', `hook request larger than ${MAX_BODY_BYTES / 1024 / 1024} MB (413)`);
      return send(res, 413);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      reject('json', 'hook request that is not valid JSON (400)');
      return send(res, 400);
    }
    if (options.rawLogFile) appendRawLog(options.rawLogFile, body);
    if (provider === 'cursor') return onCursor(body, res);
    let event: HookEvent;
    if (provider === 'codex') {
      const parsed = parseCodexInput(body);
      if (!parsed.ok) {
        reject('codex input', `Codex hook data without the expected fields (400): ${parsed.error.replace(/\s*\n\s*/g, '; ')}`);
        return send(res, 400);
      }
      // The app's helper sessions (no transcript) are no agents.
      if (parsed.helper) return send(res, 200);
      event = parsed.event;
    } else {
      const parsed = parseHookInput(body);
      if (!parsed.ok) {
        reject('hook input', `hook data without the expected fields (400): ${parsed.error.replace(/\s*\n\s*/g, '; ')}`);
        return send(res, 400);
      }
      event = parsed.event;
      if (onlyQuestions) return holdQuestion(event, res, placeOf(req));
      // A session asked the desktop app how much of the plan's limits is used: the answer is in this event.
      const plan = claudePlanOfHook(body, now());
      if (plan && plans.offer(plan)) scheduleBroadcast();
    }
    // How full the session's context is: read from its transcript a little later, outside this request.
    // Not at the end of a compaction: the transcript does not have it yet, and would give the old value again.
    if (isOther(event) || event.hook_event_name !== 'PostCompact') context?.note(event.session_id, event.transcript_path, provider);
    // The project the Codex app files the chat under, also outside this request.
    if (provider === 'codex' && codexProjects) {
      const { session_id: sessionId, cwd } = event;
      void codexProjects.projectOf(sessionId, cwd).then((project) => {
        if (project !== null && board.setProject(sessionId, project)) scheduleBroadcast();
      });
    }
    // Where a Claude session runs, which its hooks send along, so a tap can open it there.
    const place = provider === 'claude' ? placeOf(req) : null;
    const noteApp = () => {
      if (place && notePlace(event.session_id, place)) scheduleBroadcast();
    };
    if (!isOther(event) && event.hook_event_name === 'PermissionRequest') {
      holdPermission(event, res, provider);
      return noteApp();
    }
    noteUnshown(event);

    // An Elicitation gets the same empty answer as a status event: the app shows its own dialog. So does
    // PreCompact, whose answer could stop the compaction or add to what it is told.
    for (const { permission, outcome } of board.apply(event, now(), provider)) closeOut(permission, outcome);
    const window = provider === 'claude' ? claudeWindowOfHook(body) : null;
    if (window !== null) board.setAppWindow(event.session_id, window);
    noteApp();
    scheduleBroadcast();
    if (options.simulateHang) return; // Claude Code gives up after the hook's timeout
    send(res, 200);
  }

  /**
   * What Cursor's forwarder reports: when a turn began and how it ended. On a way of its own, which knows neither
   * requests nor an answer to them, and reads no file for it.
   */
  function onCursor(body: unknown, res: http.ServerResponse): void {
    const parsed = parseCursorInput(body);
    if (!parsed.ok) {
      reject('cursor input', `Cursor hook data without the expected fields (400): ${parsed.error.replace(/\s*\n\s*/g, '; ')}`);
      return send(res, 400);
    }
    for (const { permission, outcome } of board.apply(parsed.event, now(), 'cursor')) closeOut(permission, outcome);
    if (parsed.answer !== null) board.setAnswer(parsed.event.session_id, parsed.answer);
    scheduleBroadcast();
    send(res, 200);
  }

  /**
   * Where a Claude session says it runs: in the desktop app, or in T3 Code. The app counts first: started from a
   * terminal of T3 Code, it passes that thread's id on to sessions which are not in T3 Code. No proof of anything:
   * it only tells which link to build, and whether something else shows the session's questions as well.
   */
  function placeOf(req: http.IncomingMessage): Place | null {
    const appSession = req.headers[APP_SESSION_HEADER];
    if (typeof appSession === 'string' && APP_SESSION.test(appSession)) return { appSession, asks: true };
    const t3Thread = req.headers[T3_THREAD_HEADER];
    return typeof t3Thread === 'string' && T3_ID.test(t3Thread) ? { t3Thread, asks: req.headers[ENTRYPOINT_HEADER] === T3_ENTRYPOINT } : null;
  }

  function notePlace(sessionId: string, place: Place): boolean {
    return 'appSession' in place ? board.setAppSession(sessionId, place.appSession) : board.setT3Thread(sessionId, place.t3Thread);
  }

  /**
   * A question of Claude, from the hook only questions have. It stands on the display when it comes from the main
   * agent of a session in the desktop app or in T3 Code, which show their own card at the same time, and has the
   * form the display answers. Anything else goes back empty: the hook for all events has it too and tells the display.
   */
  function holdQuestion(event: HookEvent, res: http.ServerResponse, place: Place | null): void {
    const asks = !isOther(event) && event.hook_event_name === 'PermissionRequest' && event.tool_name === QUESTION_TOOL ? event : null;
    const questions = asks && place?.asks && asks.agent_id === undefined && !asks.mcp_server ? questionsOf(asks.tool_input) : null;
    // The same question twice at once: nobody could tell which of them was answered.
    if (!asks || !questions || board.asksAgain(asks)) return send(res, 200);
    hold(asks, res, 'claude', options.questionHoldMs ?? options.holdMs, questions);
    if (place) notePlace(asks.session_id, place);
  }

  function holdPermission(event: PermissionRequestEvent, res: http.ServerResponse, provider: Provider): void {
    if (provider === 'claude' && Object.hasOwn(ANSWERED_IN_APP, event.tool_name)) {
      // A question or a plan, not a permission: straight back to the app, which asks the user.
      board.askUser(event, now());
      scheduleBroadcast();
      return send(res, 200);
    }
    if (provider === 'codex') {
      // The Codex app waits for this hook before it shows anything. With "approve for me" its own reviewer
      // decides and nobody looks at a card, so the request goes straight back.
      void (context?.codexReviewer(event.transcript_path ?? null) ?? Promise.resolve(null)).then((reviewer) => {
        if (res.writableEnded || res.destroyed) return;
        if (reviewer === 'auto_review') {
          board.touch(event, now(), 'codex');
          scheduleBroadcast();
          return send(res, 200);
        }
        hold(event, res, provider, options.codexHoldMs ?? options.holdMs);
      });
      return;
    }
    hold(event, res, provider, options.holdMs);
  }

  function hold(
    event: PermissionRequestEvent,
    res: http.ServerResponse,
    provider: Provider,
    holdMs: number,
    questions: QuestionView[] | null = null,
  ): void {
    const at = now();
    const tooMany = questions
      ? board.openQuestions() >= MAX_OPEN_QUESTIONS || board.openQuestions(event.session_id) >= MAX_OPEN_QUESTIONS_PER_SESSION
      : board.pendingCount() - board.openQuestions() >= MAX_OPEN_PERMISSIONS;
    const id = randomUUID();
    board.addPermission(id, event, at, holdMs, provider, questions);
    const timer = setTimeout(() => finish(id, 'timed-out'), holdMs);
    held.set(id, { res, timer });
    res.on('close', () => {
      // Closed before an answer: the request was answered in the app (allowed, rejected or cancelled with
      // Esc). The hub cannot tell which; the app knows.
      const entry = held.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      held.delete(id);
      const closedAt = now();
      // Not so for a question: an answer in the app leaves the connection open and shows in PostToolUse. Whoever
      // hangs up has not answered it, so it goes on waiting in the app until the session says otherwise.
      const outcome = questions ? 'handed-to-app' : 'decided-in-app';
      if (questions ? board.hungUp(id, closedAt) : board.settle(id, outcome, closedAt)) report(board.permissions.get(id)!, outcome, closedAt, questions ? 'connection closed' : undefined);
      scheduleBroadcast();
    });
    if (tooMany) finish(id, 'handed-to-app', questions ? 'too many open questions' : 'too many open requests');
    else scheduleBroadcast();
  }

  /** Settles a held request, answers Claude Code and records it. */
  function finish(id: string, outcome: PermissionOutcome, note?: string): boolean {
    const at = now();
    if (!board.settle(id, outcome, at)) return false;
    report(board.permissions.get(id)!, outcome, at, note);
    release(id, outcome === 'allowed' ? 'allow' : outcome === 'denied' ? 'deny' : null);
    scheduleBroadcast();
    return true;
  }

  /** For requests the board settled on its own (decided in the app, session ended), and answers confirmed. */
  function closeOut(permission: Permission, outcome: PermissionOutcome): void {
    clearTimeout(confirming.get(permission.id));
    confirming.delete(permission.id);
    report(permission, outcome, permission.resolvedAt ?? now());
    release(permission.id, null);
  }

  /** Answers a held request: a decision, or an empty body that leaves it to the app. */
  function release(id: string, decision: 'allow' | 'deny' | null): void {
    respond(id, decision === 'allow' ? { behavior: 'allow' } : decision === 'deny' ? { behavior: 'deny', message: DENY_MESSAGE } : null);
  }

  function respond(id: string, decision: Record<string, unknown> | null): void {
    const entry = held.get(id);
    if (!entry) return;
    held.delete(id);
    clearTimeout(entry.timer);
    if (entry.res.writableEnded || entry.res.destroyed) return;
    if (!decision) return send(entry.res, 200);
    const body = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });
    send(entry.res, 200, body, 'application/json');
  }

  function report(permission: Permission, outcome: PermissionOutcome, at: number, note?: string): void {
    const session = board.sessions.get(permission.sessionId);
    const cwd = session?.cwd ?? '';
    audit.write({ permission, cwd, outcome, at, provider: session?.provider, title: session?.title ?? null, ...(note ? { note } : {}) });
    decisions.add({
      id: permission.id,
      at,
      outcome,
      tool: permission.tool,
      what: decisionWhat(permission.tool, permission.input, permission.mcpServer),
      project: session?.project ?? projectName(cwd),
      title: session?.title ?? null,
      provider: session?.provider ?? null,
    });
    log(`${clockTime(at)}  ${projectName(cwd) || permission.sessionId.slice(0, 8)} · ${permission.tool}  ${outcome}`);
  }

  /**
   * Tells the console why a request was turned away, so a missing token or a wrong address shows up.
   * Never with the token. The same reason at most once a minute, with the number of repeats since.
   */
  /**
   * Prompts that do not reach the display, named once per kind in the log, without what they ask: an MCP
   * server asking the user during its tool call (Elicitation; the hub never answers one, the app shows its
   * own dialog), and notification types the display does not use. So a card that shows only in the app
   * can be traced to what, if anything, reached the hub.
   */
  function noteUnshown(event: HookEvent): void {
    if (isOther(event)) return;
    let kind: string;
    let line: string;
    if (event.hook_event_name === 'Elicitation') {
      const server = printable(event.mcp_server_name ?? 'unknown');
      const mode = printable(event.mode ?? 'form');
      kind = `elicitation ${server} ${mode}`;
      line = `MCP server "${server}" asked the user (elicitation, ${mode}); the app shows its own dialog.`;
    } else if (event.hook_event_name === 'Notification' && !showsNotification(event.notification_type ?? '')) {
      const type = printable(event.notification_type ?? 'none');
      kind = `notification ${type}`;
      line = `Notification "${type}" (not shown on the display).`;
    } else {
      return;
    }
    if (noted.has(kind) || noted.size >= MAX_NOTED) return;
    noted.add(kind);
    log(`${clockTime(now())}  ${line}`);
  }

  function reject(key: RejectionKey, message: string): void {
    const at = now();
    // The display says that something was turned away, how often and why, so that the log gets a look.
    const count = rejected !== null && at < rejected.until ? rejected.count + 1 : 1;
    rejected = { count, lastAt: at, until: at + REJECTION_HINT_MS, reason: REJECTION_REASONS[key] };
    scheduleBroadcast();
    const last = rejections.get(key);
    if (last && at - last.loggedAt < REJECTION_LOG_INTERVAL_MS) {
      last.repeats++;
      return;
    }
    const repeats = last?.repeats ? ` (${last.repeats} more since the last message)` : '';
    rejections.set(key, { loggedAt: at, repeats: 0 });
    log(`${clockTime(at)}  Rejected ${message}${repeats}`);
  }

  // ---------- WebSocket ----------

  function onUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
    // A socket that fails before the handshake (a reset, an aborted client) concerns only itself.
    socket.on('error', () => socket.destroy());
    const refuse = (status: number, key: RejectionKey, message: string) => {
      reject(key, `${message} (${status})`);
      socket.write(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    if (!allowedHost(req.headers.host)) {
      return refuse(403, 'foreign host', `display connection with the Host header ${quote(req.headers.host)}`);
    }
    const pathname = pathOf(req.url);
    if (pathname === null) return refuse(400, 'request target', 'display connection with an unreadable target');
    if (!allowedOrigin(req.headers.origin)) {
      return refuse(403, 'foreign origin', `display connection from the origin ${quote(req.headers.origin)}`);
    }
    if (pathname !== WS_PATH) return refuse(404, 'display path', 'display connection to an unknown path');
    if (!hasSessionToken(req.headers['sec-websocket-protocol'])) {
      return refuse(403, 'page token', 'display connection without the right page token; open the display with its start file');
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  }

  function onMessage(ws: WebSocket, data: RawData, isBinary: boolean): void {
    if (isBinary) return;
    let message: z.infer<typeof clientMessage>;
    try {
      message = clientMessage.parse(JSON.parse(String(data)));
    } catch {
      return;
    }
    const result =
      message.type === 'decide'
        ? decide(message.id, message.decision)
        : message.type === 'answer'
          ? answer(message.id, message.choices)
          : open(message.target);
    ws.send(JSON.stringify(result));
  }

  /**
   * Opens a session in its app, or a pull request, an issue or a monitor in the default browser. The display
   * names it; the link is built here from what the hub shows (a session it knows, a pull request or issue of
   * the owner it watches, a failing monitor) and must be one of the forms of links.ts.
   */
  function open(target: OpenMessage['target']): OpenResultMessage {
    let link: string | null = null;
    let opened: OpenedIn = 'browser';
    if ('session' in target) {
      const session = board.session(target.session);
      link = session ? sessionLink(session, options.t3Code ?? null) : null;
      // One of Cursor has no link, so it opens nowhere.
      if (session && session.provider !== 'cursor') opened = session.inT3 ? 't3' : session.provider;
    } else if ('issue' in target && options.github && github?.issues?.some((i) => i.repo === target.repo && i.number === target.issue)) {
      link = issueLink(options.github.owner, target.repo, target.issue);
    } else if ('number' in target && options.github && github?.pullRequests.some((pr) => pr.repo === target.repo && pr.number === target.number)) {
      link = pullLink(options.github.owner, target.repo, target.number);
    } else if ('monitor' in target && options.uptimeKuma && uptimeKuma?.view().monitors?.failing.some((m) => m.id === target.monitor)) {
      link = monitorLink(options.uptimeKuma.url, target.monitor);
    }
    if (link === null || !isOpenableLink(link)) return { type: 'open-result', ok: false, reason: 'unknown' };
    if (lastOpened !== null && now() - lastOpened < OPEN_EVERY_MS) return { type: 'open-result', ok: false, reason: 'busy' };
    lastOpened = now();
    try {
      (options.open ?? ((l: string) => openWithSystem(l, log)))(link);
    } catch (err) {
      log(`Could not open ${link}: ${(err as Error).message}`);
      return { type: 'open-result', ok: false, reason: 'failed' };
    }
    log(`Opened ${link} for the display.`);
    return { type: 'open-result', ok: true, opened };
  }

  /** The first decision counts; any later one, from this display or another, gets "already decided". */
  function decide(id: string, decision: Decision): DecisionResultMessage {
    if (!held.has(id)) {
      return { type: 'decision-result', id, ok: false, reason: board.permissions.has(id) ? 'already-decided' : 'unknown' };
    }
    // A question is answered, never allowed or denied; it can only be left to the app.
    if (decision !== 'app' && board.permissions.get(id)?.questions) return { type: 'decision-result', id, ok: false, reason: 'invalid' };
    finish(id, decision === 'allow' ? 'allowed' : decision === 'deny' ? 'denied' : 'handed-to-app');
    return { type: 'decision-result', id, ok: true };
  }

  /**
   * The answers a person picked. The one place where the hub gives a tool its input: only for a question, as it
   * came, with the labels of the options picked. It counts as answered once PostToolUse says the tool ran with it.
   */
  function answer(id: string, choices: number[][]): DecisionResultMessage {
    const permission = board.permissions.get(id);
    if (!held.has(id) || !permission) return { type: 'decision-result', id, ok: false, reason: permission ? 'already-decided' : 'unknown' };
    const answers = permission.questions && permission.tool === QUESTION_TOOL ? answersOf(permission.questions, choices) : null;
    if (answers === null) return { type: 'decision-result', id, ok: false, reason: 'invalid' };
    const at = now();
    board.answer(id, choices, answers, at);
    respond(id, { behavior: 'allow', updatedInput: { questions: permission.input.questions, answers } });
    report(permission, 'answer-sent', at);
    confirming.set(id, setTimeout(() => notConfirmed(id), options.confirmMs ?? CONFIRM_MS));
    scheduleBroadcast();
    return { type: 'decision-result', id, ok: true };
  }

  /** Nothing was heard of an answer sent. */
  function notConfirmed(id: string): void {
    clearTimeout(confirming.get(id));
    confirming.delete(id);
    const at = now();
    if (!board.unconfirmed(id, at)) return;
    report(board.permissions.get(id)!, 'answer-unconfirmed', at);
    scheduleBroadcast();
  }

  function stateMessage(): StateMessage {
    return {
      type: 'state',
      now: now(),
      ...board.view(),
      pullRequests: github?.pullRequests ?? [],
      hub: {
        startedAt,
        lastEventAt: board.lastEventAt,
        sound: options.sound,
        quietAfterMs: options.quietAfterMs ?? 0,
        remindAfterMs: options.remindAfterMs ?? 0,
        night: options.night ?? null,
        nightSound: options.nightSound ?? 'quiet',
        build,
        rejected,
        rawLog: Boolean(options.rawLogFile),
        newRelease: newerRelease(github?.latestRelease ?? null, options.version),
        hardwareDue: options.hardwareDue ?? null,
      },
      github: github?.view() ?? null,
      hardware: hardware?.view() ?? null,
      uptimeKuma: uptimeKuma?.view() ?? null,
      plans: plans.view(),
      decisions: decisions.view(),
      calendar: calendar?.view() ?? null,
      issues: github?.issues ?? null,
    };
  }

  function scheduleBroadcast(): void {
    if (broadcastTimer || closing) return;
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null;
      const message = JSON.stringify(stateMessage());
      for (const client of wss.clients) if (client.readyState === WebSocket.OPEN) client.send(message);
      sessionFile.save(board.snapshot());
    }, BROADCAST_DELAY_MS);
  }

  // ---------- checks and helpers ----------

  function allowedHost(host: string | undefined): boolean {
    return host === `${HOST}:${port}` || host === `localhost:${port}`;
  }

  function allowedOrigin(origin: string | undefined): boolean {
    return origin === `http://${HOST}:${port}` || origin === `http://localhost:${port}`;
  }

  function authorized(header: string | undefined): boolean {
    if (!header) return false;
    const given = Buffer.from(header);
    return hookAuthorizations.some((expected) => given.length === expected.length && timingSafeEqual(given, expected));
  }

  function hasSessionToken(header: string | undefined): boolean {
    if (!header) return false;
    const expected = Buffer.from(WS_SESSION_PREFIX + sessionToken);
    return header
      .split(',')
      .map((value) => Buffer.from(value.trim()))
      .some((given) => given.length === expected.length && timingSafeEqual(given, expected));
  }

  function setSecurityHeaders(res: http.ServerResponse): void {
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; ` +
        `connect-src ws://${HOST}:${port} ws://localhost:${port}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
  }

  function appendRawLog(file: string, body: unknown): void {
    const line = `${JSON.stringify({ ts: new Date().toISOString(), body })}\n`;
    fs.appendFile(file, line, { encoding: 'utf8', mode: 0o600 }, (err) => {
      if (err) log(`Raw log: ${err.message}`);
    });
  }

  return {
    get port() {
      return port;
    },
    board,
    missingBuild,
    async close() {
      closing = true;
      clearInterval(sweepTimer);
      github?.stop();
      hardware?.stop();
      uptimeKuma?.stop();
      calendar?.stop();
      context?.stop();
      for (const id of [...confirming.keys()]) notConfirmed(id);
      if (broadcastTimer) clearTimeout(broadcastTimer);
      // Whatever is still held goes back to the app's own card.
      for (const id of [...held.keys()]) finish(id, 'handed-to-app', 'hub stopped');
      for (const client of wss.clients) client.terminate();
      wss.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      sessionFile.save(board.snapshot());
      await Promise.all([audit.flush(), plans.flush(), uptimeKuma?.flush(), sessionFile.flush()]);
    },
  };
}

function send(res: http.ServerResponse, status: number, body?: Buffer | string, type?: string): void {
  const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, { ...(type ? { 'Content-Type': type } : {}), 'Content-Length': payload?.length ?? 0 });
  res.end(payload);
}

/** A name from hook data for one log line: control characters replaced, cut to 100 characters. */
function printable(value: string): string {
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '?');
  return clean.length > 100 ? `${clean.slice(0, 100)}…` : clean;
}

function clockTime(at: number): string {
  return new Date(at).toTimeString().slice(0, 8);
}

/** A header value for the console: quoted, shortened, control characters escaped. */
function quote(value: string | undefined): string {
  return value === undefined ? '(none)' : JSON.stringify(value.length > 100 ? `${value.slice(0, 100)}…` : value);
}

function isJson(contentType: string | undefined): boolean {
  return (contentType ?? '').split(';')[0]!.trim().toLowerCase() === 'application/json';
}

function isForm(contentType: string | undefined): boolean {
  return (contentType ?? '').split(';')[0]!.trim().toLowerCase() === 'application/x-www-form-urlencoded';
}

/** The path of a request target, or null when it cannot be read (an upgrade with "http://[" and the like). */
function pathOf(url: string | undefined): string | null {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname;
  } catch {
    return null;
  }
}

/** Equal secrets, compared in constant time. */
function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The body, or null if it is larger than the limit (it is read to the end but not kept). */
function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = Number(req.headers['content-length'] ?? 0) > limit;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) tooLarge = true;
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks)));
    req.on('close', () => resolve(null));
    req.on('error', reject);
  });
}
