#!/usr/bin/env node
// Stellwerk's command line: start the hub; add and remove the hooks, the GitHub token, Uptime Kuma's API key
// and the calendars; on Windows also the firewall rule, the start at logon and the hardware monitor.
//
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { format, isDeepStrictEqual, parseArgs } from 'node:util';
import { GITHUB_OWNER, HOST, QUESTION_HOOK_PATH, defaultPaths, deleteRawLog, loadConfig, nightOf, readJsonFile, setConfigValue, uptimeKumaAddress } from './config.ts';
import { CALENDAR_NAME, CalendarWatcher, calendarAddress, calendarSource, describeCalendarProblem } from './hub/calendar.ts';
import { GitHubWatcher, describeProblem } from './hub/github.ts';
import { UptimeKumaWatcher, describeUptimeKumaProblem } from './hub/kuma.ts';
import {
  HARDWARE_INTERVAL_MS,
  LHM_PORT,
  LHM_SETTINGS_FILE,
  appSettingsXml,
  parseAppSettings,
} from './hub/hardware.ts';
import { codexStateFile } from './hub/codex-projects.ts';
import { codexSessionIndex, codexTranscriptsRoot, defaultTranscriptsRoot } from './hub/context.ts';
import {
  codexHooksFile,
  forwarderCommand,
  forwarderState,
  lastingNode,
  nodeOfCommand,
  removeForwarder,
  shellQuoted,
  stellwerkCodexCommands,
  withStellwerkCodexHooks,
  withoutStellwerkCodexHooks,
  writeForwarder,
} from './setup/codex-settings.ts';
import { CURSOR_EVENTS, cursorHooksFile, holdsNothing, stellwerkCursorCommands, withStellwerkCursorHooks, withoutStellwerkCursorHooks } from './setup/cursor-settings.ts';
import { checkRelease, isInside, npmOf, previousReleases, releaseDir, releaseFiles, releaseVersion } from './setup/update.ts';
import { displayKey, displayStartPage, hookToken, startHub } from './hub/hub.ts';
import { protectFiles } from './private-files.ts';
import { byHand, usage } from './usage.ts';
import {
  DISPLAY_TASK,
  HUB_TASK,
  commandLine,
  describeScreens,
  displayPlacement,
  displayTask,
  hubTask,
  pickScreen,
  screenNumber,
  taskXml,
  updateScreen,
} from './setup/autostart.ts';
import {
  DEFAULT_SETTINGS_FILE,
  TOKEN_ENV,
  formatSettings,
  hideToken,
  isStellwerkHandler,
  stellwerkHooks,
  lineDiff,
  sandboxWithoutHub,
  withStellwerkHooks,
  withoutStellwerkHooks,
} from './setup/claude-settings.ts';
import {
  HARDWARE_TASK,
  LHM_ARCHIVE_SHA256,
  LHM_ARCHIVE_URL,
  LHM_EXE,
  LHM_USER,
  LHM_VERSION,
  checkArchive,
  downloadArchive,
  hardwareTask,
  installFiles,
  lhmSettings,
  removeFiles,
  unzip,
} from './setup/hardware.ts';
import { T3_PORT, t3Environment } from './setup/t3code.ts';
import {
  addFirewallRule,
  conhostPath,
  currentUser,
  deleteTask,
  edgeWithProfile,
  endTask,
  findEdge,
  firewallRuleName,
  getUserEnv,
  isElevated,
  listScreens,
  registerTask,
  removeFirewallRule,
  setUserEnv,
  startTask,
  stopProgram,
  taskDefinition,
  taskExists,
  taskState,
} from './setup/windows.ts';
import {
  ensureToken,
  isGitHubToken,
  isUptimeKumaKey,
  readCalendarSources,
  readGitHubToken,
  readUptimeKumaKey,
  removeCalendarSource,
  removeGitHubToken,
  removeUptimeKumaKey,
  saveCalendarSource,
  saveGitHubToken,
  readToken,
  saveUptimeKumaKey,
  writeDisplayStart,
} from './token.ts';

/** hub.log is moved to hub.log.1 when it grows beyond this at a start. */
const MAX_HUB_LOG_BYTES = 1024 * 1024;
/** How often a hub started with --exit-with-parent looks whether its parent still runs. */
const PARENT_CHECK_MS = 2000;

const WINDOWS = process.platform === 'win32';
/** How the hub is started: by its task on Windows, elsewhere by hand so far. */
const START_HUB = WINDOWS ? 'stellwerk start' : 'stellwerk serve';

/** The repository root: one level above src/ (running from source) or dist/ (built). */
const ROOT = path.join(import.meta.dirname, '..');
const VERSION = (JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      yes: { type: 'boolean', short: 'y', default: false },
      settings: { type: 'string', default: DEFAULT_SETTINGS_FILE },
      'debug-raw': { type: 'boolean', default: false },
      'simulate-hang': { type: 'boolean', default: false },
      'log-file': { type: 'string' },
      'exit-with-parent': { type: 'boolean', default: false },
      owner: { type: 'string' },
      url: { type: 'string' },
      user: { type: 'string' },
      open: { type: 'string' },
      port: { type: 'string' },
      screen: { type: 'string' },
      'keep-previous': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', default: false },
    },
  });
  const [command, action] = positionals;

  if (values.version) return void console.log(VERSION);
  if (values.help || !command) return void console.log(usage(VERSION, process.platform, defaultPaths()));
  const instead = WINDOWS ? null : byHand(command, defaultPaths());
  if (instead !== null) throw new Error(instead);
  if (command === 'serve') {
    return serve(values['debug-raw'], values['simulate-hang'], values['log-file'], values['exit-with-parent']);
  }
  if (command === 'hooks' && (action === 'install' || action === 'uninstall')) {
    return hooks(action, values.settings, values.yes);
  }
  if (command === 'install' || command === 'uninstall') return firewall(command);
  if (command === 'autostart' && (action === 'install' || action === 'uninstall')) {
    return autostart(action, values.yes, values.screen);
  }
  if (command === 'github' && (action === 'token' || action === 'remove')) return githubToken(action, values.owner);
  if (command === 'kuma' && (action === 'key' || action === 'remove')) return uptimeKumaKey(action, values.url);
  if (command === 'calendar' && (action === 'add' || action === 'remove' || action === 'list')) return calendar(action, positionals[2], values.user);
  if (command === 'hardware' && (action === 'install' || action === 'uninstall')) return hardware(action, values.yes);
  if (command === 'codex' && (action === 'install' || action === 'uninstall')) return codex(action, values.yes);
  if (command === 'cursor' && (action === 'install' || action === 'uninstall')) return cursor(action, values.yes);
  if (command === 't3code' && (action === 'install' || action === 'uninstall')) return t3code(action, values.open, values.port);
  if (command === 'raw-log' && action === 'delete') return rawLogDelete();
  if (command === 'update') return update(action, values.yes, values.screen, values['keep-previous']);
  if (command === 'start' || command === 'stop' || command === 'restart') return control(command);
  if (command === 'setup') return setup(values.yes, values.screen);
  if (command === 'teardown') return teardown(values.yes);
  if (command === 'status') return status();
  console.error(usage(VERSION, process.platform, defaultPaths()));
  process.exitCode = 2;
}

async function serve(
  debugRaw: boolean,
  simulateHang: boolean,
  logFile: string | undefined,
  exitWithParent: boolean,
): Promise<void> {
  if (logFile) logToFile(logFile);
  const paths = defaultPaths();
  let wereOpen: string[];
  try {
    wereOpen = protectFiles(paths);
  } catch (err) {
    throw new Error(`Stellwerk starts only when its files are yours alone. ${(err as Error).message}`);
  }
  if (wereOpen.length > 0) console.log(`Other users of this computer could open these until now: ${wereOpen.join(', ')}. Now only you can.`);
  const config = loadConfig(paths.configFile);
  const { token, created } = ensureToken(paths.tokenFile);
  const rawLog = debugRaw || config.debugRawLog;
  const githubToken = config.githubOwner ? readGitHubToken(paths.githubTokenFile) : null;
  const github =
    config.githubOwner && githubToken
      ? { owner: config.githubOwner, token: githubToken, intervalMs: config.githubIntervalSeconds * 1000, issues: config.githubIssues }
      : null;
  const calendars = readCalendarSources(paths.calendarsFile);
  // LibreHardwareMonitor runs while the hub runs: its task (registered by `hardware install`, with administrator
  // rights) is run and ended here, with fixed arguments. It is a program for Windows.
  const hardware = config.hardwareMonitor && WINDOWS
    ? {
        settingsFile: path.join(paths.hardwareDir, LHM_SETTINGS_FILE),
        intervalMs: HARDWARE_INTERVAL_MS,
        task: { run: () => startTask(HARDWARE_TASK), end: () => endTask(HARDWARE_TASK) },
      }
    : null;
  const kumaKey = config.uptimeKumaUrl ? readUptimeKumaKey(paths.uptimeKumaKeyFile) : null;
  const uptimeKuma =
    config.uptimeKumaUrl && kumaKey
      ? { url: config.uptimeKumaUrl, key: kumaKey, intervalMs: config.uptimeKumaIntervalSeconds * 1000, stateFile: paths.uptimeKumaStateFile }
      : null;
  let hub;
  try {
    hub = await startHub({
      port: config.port,
      token,
      holdMs: config.holdSeconds * 1000,
      codexHoldMs: config.codexHoldSeconds * 1000,
      questionHoldMs: config.questionHoldSeconds * 1000,
      t3Code: config.t3Code ?? null,
      scale: config.scale,
      version: VERSION,
      hardwareDue: hardware ? hardwareDue(paths.hardwareStateFile) : null,
      sound: config.sound,
      quietAfterMs: config.quietAfterMinutes * 60_000,
      remindAfterMs: config.remindAfterSeconds * 1000,
      night: nightOf(config),
      nightSound: config.nightSound,
      auditFile: paths.auditFile,
      uiRoot: path.join(ROOT, 'ui'),
      webRoot: path.join(ROOT, 'dist', 'ui'),
      rawLogFile: rawLog ? paths.rawLogFile : null,
      simulateHang,
      github,
      hardware,
      uptimeKuma,
      calendar: calendars.length > 0 ? { sources: calendars, intervalMs: config.calendarIntervalSeconds * 1000 } : null,
      context: {
        root: defaultTranscriptsRoot(),
        codexRoot: codexTranscriptsRoot(paths.codexHome),
        codexIndex: codexSessionIndex(paths.codexHome),
        windows: config.contextWindows,
      },
      plansFile: paths.plansFile,
      sessionsFile: paths.sessionsFile,
      codexStateFile: codexStateFile(paths.codexHome),
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new Error(`Port ${config.port} is already in use. Is Stellwerk running already?`);
    }
    throw err;
  }
  const url = `http://${HOST}:${hub.port}`;
  console.log(`Stellwerk ${VERSION} on ${url}`);
  // The display signs in with this file; the address alone shows only how to open it.
  try {
    writeDisplayStart(paths.displayStartFile, displayStartPage(hub.port, displayKey(token)));
    console.log(
      WINDOWS
        ? `Display: open ${paths.displayStartFile} (msedge --app=${pathToFileURL(paths.displayStartFile).href})`
        : `Display: open ${paths.displayStartFile} in Chrome or Edge`,
    );
  } catch (err) {
    console.log(`The display's start file could not be written: ${(err as Error).message}`);
  }
  console.log(`Hold time ${config.holdSeconds} s, for questions ${config.questionHoldSeconds} s. Audit log: ${paths.auditFile}`);
  if (created) console.log(`A new token was created. Run "stellwerk hooks install" so that Claude Code sends it.`);
  if (hub.missingBuild) console.log('The display is not built yet. Run "npm run build" first.');
  if (rawLog) console.log(`Debug: raw hook data goes to ${paths.rawLogFile}. It holds prompts and code, delete it afterwards.`);
  if (simulateHang) console.log('Debug: status hooks are not answered (simulated hang).');
  if (github) {
    console.log(`Open pull requests${github.issues ? ' and the issues assigned to you' : ''} of ${github.owner} from api.github.com, every ${config.githubIntervalSeconds} s.`);
  } else if (config.githubOwner) {
    console.log(`githubOwner is set, but there is no GitHub token. Run "stellwerk github token".`);
  }
  if (hardware) {
    console.log(`Hardware values from LibreHardwareMonitor on 127.0.0.1:${LHM_PORT}, every ${HARDWARE_INTERVAL_MS / 1000} s; it runs while the hub runs.`);
  } else if (config.hardwareMonitor) {
    console.log('hardwareMonitor is set, but the hardware values come on Windows only so far.');
  }
  if (uptimeKuma) {
    console.log(`Monitors of Uptime Kuma from ${uptimeKuma.url}/metrics, every ${config.uptimeKumaIntervalSeconds} s.`);
  } else if (config.uptimeKumaUrl) {
    console.log(`uptimeKumaUrl is set, but there is no API key. Run "stellwerk kuma key".`);
  }
  if (calendars.length > 0) {
    console.log(`Calendars ${calendars.map((c) => `"${c.name}"`).join(', ')} from their links, every ${config.calendarIntervalSeconds} s.`);
  }

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void hub.close().then(() => process.exit(0));
  };
  // SIGHUP: the terminal it runs in was closed. What is held goes back to the apps then as well.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, stop);
  // Only now is it true: a signal before would have ended the hub hard.
  console.log('Ctrl+C stops the hub.\n');
  if (exitWithParent) watchParent(stop);
}

/**
 * Stops the hub when the process that started it ends. The task at logon runs the hub under a console
 * host without a window; ending the task ends only that host, so the hub has to notice by itself.
 */
function watchParent(stop: () => void): void {
  const parent = process.ppid;
  const timer = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ESRCH') return;
      clearInterval(timer);
      console.log(`${new Date().toTimeString().slice(0, 8)}  The process that started the hub has ended; stopping.`);
      stop();
    }
  }, PARENT_CHECK_MS);
}

async function hooks(action: 'install' | 'uninstall', file: string, yes: boolean): Promise<void> {
  const paths = defaultPaths();
  const config = loadConfig(paths.configFile);
  const exists = fs.existsSync(file);
  const before = exists ? fs.readFileSync(file, 'utf8') : '';
  const current = exists ? readJsonFile(file) : {};
  if (typeof current !== 'object' || current === null || Array.isArray(current)) {
    throw new Error(`${file} does not hold a JSON object. Nothing changed.`);
  }
  const settings = current as Record<string, unknown>;
  const after = formatSettings(action === 'install' ? withStellwerkHooks(settings, config.port, hookToken(ensureToken(paths.tokenFile).token)) : withoutStellwerkHooks(settings));
  // Without a settings file there are no hooks to remove, and none is written.
  const settingsChange = (exists || action === 'install') && normalize(after) !== normalize(before);

  // Before 0.17.0 the token came from a user environment variable, which every program got. It goes, unless this
  // was about another file and the user's own settings still have hooks that need it.
  const envChange = WINDOWS && getUserEnv(TOKEN_ENV) !== null && !(path.resolve(file) !== DEFAULT_SETTINGS_FILE && needsTokenEnv());

  if (!settingsChange && !envChange) return void console.log('Nothing to change.');
  if (settingsChange) {
    console.log(`${file}\n`);
    console.log(colorDiff(lineDiff(before, after).map(hideToken)));
    console.log();
  }
  if (envChange) {
    console.log(`Remove the user environment variable ${TOKEN_ENV}${action === 'install' ? ': the hooks carry a token of their own' : ''}.`);
  }
  if (!(await confirm(yes))) return void console.log('Nothing changed.');

  if (settingsChange) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (exists) {
      const backup = `${file}.stellwerk-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
      fs.copyFileSync(file, backup);
      console.log(`Backup: ${backup}`);
    }
    // The mode counts only for a new file, and not on Windows.
    fs.writeFileSync(file, after, { mode: 0o600 });
    console.log(`Written: ${file}`);
    // Its rights stay as they are: the file is not Stellwerk's.
    if (!WINDOWS && action === 'install' && (fs.statSync(file).mode & 0o077) !== 0) {
      console.log(`Other users of this computer may read this file, and with it the hooks' token, which can only report events. To close it: chmod 600 ${shellQuoted(file)}`);
    }
  }
  if (envChange) {
    setUserEnv(TOKEN_ENV, null);
    console.log(`${TOKEN_ENV} removed.`);
  }
  console.log('The Claude desktop app takes the change over in running sessions; a terminal running Claude Code may need a restart.');
}

/** Whether the user's own Claude Code settings still have hooks from before 0.17.0, which take the token from the variable. */
function needsTokenEnv(): boolean {
  return fs.existsSync(DEFAULT_SETTINGS_FILE) && fs.readFileSync(DEFAULT_SETTINGS_FILE, 'utf8').includes(`$${TOKEN_ENV}`);
}

function firewall(command: 'install' | 'uninstall'): void {
  const config = loadConfig(defaultPaths().configFile);
  const name = firewallRuleName(config.port);
  try {
    if (command === 'install') addFirewallRule(config.port);
    else removeFirewallRule(config.port);
  } catch (err) {
    throw new Error(`${(err as Error).message}\nRun this in a terminal opened as administrator.`);
  }
  console.log(
    command === 'install'
      ? `Firewall rule "${name}" added: inbound connections to TCP ${config.port} from other machines are blocked.`
      : `Firewall rule "${name}" removed.`,
  );
}

async function autostart(action: 'install' | 'uninstall', yes: boolean, screenOption: string | undefined): Promise<void> {
  const paths = defaultPaths();
  const config = loadConfig(paths.configFile);

  if (action === 'uninstall') {
    const existing = [HUB_TASK, DISPLAY_TASK].filter(taskExists);
    if (existing.length === 0) return void console.log('There are no Stellwerk tasks in the Task Scheduler.');
    console.log(`Remove the tasks ${existing.map((name) => `"${name}"`).join(' and ')} from the Task Scheduler.`);
    console.log('A hub or display already running keeps running until you close it or log off.\n');
    if (!(await confirm(yes))) return void console.log('Nothing changed.');
    for (const name of existing) deleteTask(name);
    return void console.log('Removed.');
  }

  const cli = path.join(ROOT, 'dist', 'cli.js');
  if (!fs.existsSync(cli)) throw new Error('dist/cli.js is missing. Run "npm run build" first.');
  const given = screenNumber(screenOption);
  const screens = listScreens();
  const screen = pickScreen(screens, given);
  const user = currentUser();
  const tasks = [
    hubTask({ node: process.execPath, cli, root: ROOT, logFile: paths.hubLogFile, conhost: conhostPath() }),
    // The start file signs the display in; the hub writes it when it starts, before the display opens.
    displayTask({ edge: findEdge(), url: pathToFileURL(paths.displayStartFile).href, profileDir: paths.displayProfileDir, screen, root: ROOT }),
  ];

  console.log(`Screens:\n${describeScreens(screens)}\nThe display goes full screen on screen ${screens.indexOf(screen) + 1}.\n`);
  for (const task of tasks) {
    const when = task.delaySeconds > 0 ? `${task.delaySeconds} s after logon` : 'at logon';
    console.log(`Task "${task.name}" for ${user}, ${when}:\n  ${commandLine([task.action.command, ...task.action.args])}\n`);
  }
  if (!(await confirm(yes))) return void console.log('Nothing changed.');
  for (const task of tasks) registerTask(task.name, taskXml(task, user));
  console.log('Registered. Both start at your next logon. To start them now (the hub only if none is running):');
  console.log(`  schtasks /Run /TN "${HUB_TASK}"`);
  console.log(`  schtasks /Run /TN "${DISPLAY_TASK}"`);
  console.log(`The hub's messages: ${paths.hubLogFile}`);
}

async function githubToken(action: 'token' | 'remove', owner: string | undefined): Promise<void> {
  const paths = defaultPaths();
  if (action === 'remove') {
    console.log(removeGitHubToken(paths.githubTokenFile) ? 'GitHub token removed. Restart the hub.' : 'There is no GitHub token.');
    return;
  }
  if (owner !== undefined && !GITHUB_OWNER.test(owner)) throw new Error(`"${owner}" is not a GitHub user or organisation name.`);
  const config = loadConfig(paths.configFile);
  const target = owner ?? config.githubOwner;
  if (!target) throw new Error('Whose pull requests? Give the owner with --owner, e.g. --owner Azentrius.');

  console.log(`A fine-grained token for ${target}: Repository access "All repositories",`);
  console.log('permissions "Pull requests: Read" and "Actions: Read", nothing else.');
  const token = (await readSecret('Paste the token (input stays hidden): ')).trim();
  if (!isGitHubToken(token)) throw new Error('That is not a fine-grained GitHub token (it starts with "github_pat_"). Nothing saved.');

  // One round before saving, so a wrong token or a missing permission shows now, not on the display.
  const trial = new GitHubWatcher({ owner: target, token, intervalMs: 0 });
  await trial.poll();
  if (trial.problem) throw new Error(`GitHub: ${describeProblem(trial.problem)} Nothing saved.`);
  const repos = new Set(trial.pullRequests.map((pr) => pr.repo)).size;
  console.log(`Works: ${trial.pullRequests.length} open pull request(s) in ${repos} repositories of ${target}.`);

  saveGitHubToken(paths.githubTokenFile, token);
  if (owner && owner !== config.githubOwner) setConfigValue(paths.configFile, 'githubOwner', owner);
  console.log(`Saved to ${paths.githubTokenFile} (readable by you only). Restart the hub to show the pull requests.`);
}

async function uptimeKumaKey(action: 'key' | 'remove', url: string | undefined): Promise<void> {
  const paths = defaultPaths();
  if (action === 'remove') {
    console.log(removeUptimeKumaKey(paths.uptimeKumaKeyFile) ? 'API key of Uptime Kuma removed. Restart the hub.' : 'There is no API key of Uptime Kuma.');
    return;
  }
  const address = url === undefined ? undefined : uptimeKumaAddress(url);
  if (address === null) throw new Error(`"${url}" is not an address like http://192.0.2.10:3001 (http or https, no path).`);
  const config = loadConfig(paths.configFile);
  const target = address ?? config.uptimeKumaUrl;
  if (!target) throw new Error("Where is Uptime Kuma? Give its address with --url, e.g. --url http://192.0.2.10:3001.");

  console.log(`An API key of Uptime Kuma at ${target}: in Uptime Kuma, Settings, API Keys, "Add API Key".`);
  console.log('Such a key can read /metrics and nothing else.');
  if (target.startsWith('http:')) console.log('The address is plain http: the key goes over your network unencrypted, like the metrics.');
  const key = (await readSecret('Paste the key (input stays hidden): ')).trim();
  if (!isUptimeKumaKey(key)) throw new Error('That is not an API key of Uptime Kuma (it starts with "uk" and a number). Nothing saved.');

  // One round before saving, so a wrong key or address shows now, not on the display.
  const trial = new UptimeKumaWatcher({ url: target, key, intervalMs: 0 });
  await trial.poll();
  if (trial.problem) throw new Error(`Uptime Kuma ${describeUptimeKumaProblem(trial.problem)} Nothing saved.`);
  const { failing, up, maintenance } = trial.monitors!;
  console.log(`Works: ${up} up, ${failing.length} failing, ${maintenance} in maintenance.`);

  saveUptimeKumaKey(paths.uptimeKumaKeyFile, key);
  if (target !== config.uptimeKumaUrl) setConfigValue(paths.configFile, 'uptimeKumaUrl', target);
  console.log(`Saved to ${paths.uptimeKumaKeyFile} (readable by you only). Restart the hub to show the monitors.`);
}

async function calendar(action: 'add' | 'remove' | 'list', name: string | undefined, user: string | undefined): Promise<void> {
  const paths = defaultPaths();
  if (action === 'list') {
    const sources = readCalendarSources(paths.calendarsFile);
    if (sources.length === 0) return void console.log('No calendars. Add one with: stellwerk calendar add <name>');
    for (const source of sources) console.log(`  ${source.name}: ${new URL(source.url).host}${source.user ? `, as ${source.user}` : ''}`);
    return;
  }
  if (name === undefined || !CALENDAR_NAME.test(name)) throw new Error('Give the calendar a name: up to 40 letters, digits and spaces, e.g. stellwerk calendar add Work');
  if (action === 'remove') {
    console.log(removeCalendarSource(paths.calendarsFile, name) ? `Calendar "${name}" removed. Restart the hub.` : `There is no calendar "${name}".`);
    return;
  }
  if (user !== undefined && (user.length === 0 || user.length > 200)) throw new Error('--user needs a user name.');
  console.log('The link for subscribing to the calendar (iCalendar): in Outlook "Publish calendar", the ICS link; in Google');
  console.log('the "secret address in iCal format"; in Nextcloud the link of a calendar or task list with ?export at');
  console.log('its end, with --user and an app password. Anyone with the link can read the calendar: it is kept like a token.');
  const url = calendarAddress(await readSecret('Paste the link (input stays hidden): '));
  if (url === null) throw new Error('That is no https link (webcal links count as https). Nothing saved.');
  const password = user === undefined ? undefined : (await readSecret(`The app password of ${user} (input stays hidden): `)).trim();
  if (password === '') throw new Error('No app password given. Nothing saved.');
  const source = calendarSource.parse({ name, url, ...(user === undefined ? {} : { user, password }) });

  // One question before saving, so a wrong link or password shows now, not on the display.
  const trial = new CalendarWatcher({ sources: [source], intervalMs: 0, log: (line) => console.log(line) });
  await trial.poll();
  const problem = trial.problemOf(name);
  if (problem) throw new Error(`${describeCalendarProblem(problem)} Nothing saved.`);
  const { events, tasks } = trial.view();
  console.log(`Works: ${events.length} event(s) today and in the next six days, ${tasks.length} open task(s).`);
  saveCalendarSource(paths.calendarsFile, source);
  console.log(`Saved to ${paths.calendarsFile} (readable by you only). Restart the hub to show it.`);
}

/** T3 Code: how a tap on one of its sessions opens the thread. Asks T3 Code once; the hub never does. */
async function t3code(action: 'install' | 'uninstall', open: string | undefined, portOption: string | undefined): Promise<void> {
  const { configFile } = defaultPaths();
  const before = loadConfig(configFile).t3Code;
  if (action === 'uninstall') {
    if (!before) return void console.log('Nothing to change.');
    setConfigValue(configFile, 't3Code', undefined);
    return void console.log('A tap opens no threads of T3 Code any more. Restart the hub.');
  }
  if (open !== undefined && open !== 'app' && open !== 'browser') throw new Error('--open takes app or browser.');
  const port = portOption === undefined ? (before?.port ?? T3_PORT) : /^[1-9][0-9]{0,4}$/.test(portOption) ? Number(portOption) : 0;
  if (port < 1 || port > 65535) throw new Error('--port takes a number from 1 to 65535.');
  const t3Code = { environment: await t3Environment(port), port, open: open ?? before?.open ?? 'app' };
  setConfigValue(configFile, 't3Code', t3Code);
  console.log(`Saved to ${configFile}: a tap opens a thread of T3 Code ${t3Code.open === 'app' ? 'in its desktop app' : `in the browser, at ${HOST}:${port}`}.`);
  if (t3Code.open === 'browser') console.log('That browser has to be paired with T3 Code once; until then T3 Code shows its pairing page and forgets the thread.');
  console.log('Restart the hub. The hooks of Claude Code name the thread since 0.21.0: stellwerk status says when they are older.');
}

async function codex(action: 'install' | 'uninstall', yes: boolean): Promise<void> {
  const paths = defaultPaths();
  const file = codexHooksFile(paths.codexHome);
  const source = path.join(ROOT, 'dist', 'codex', 'hook.js');
  const script = paths.codexForwarderFile;
  if (action === 'install' && !fs.existsSync(source)) throw new Error('dist/codex/hook.js is missing. Run "npm run build" first.');
  const exists = fs.existsSync(file);
  const before = exists ? fs.readFileSync(file, 'utf8') : '';
  const current = exists ? readJsonFile(file) : {};
  if (typeof current !== 'object' || current === null || Array.isArray(current)) {
    throw new Error(`${file} does not hold a JSON object. Nothing changed.`);
  }
  const hooks = current as Record<string, unknown>;
  const next = action === 'install' ? withStellwerkCodexHooks(hooks, script, forwarderNode(stellwerkCodexCommands(hooks), script)) : withoutStellwerkCodexHooks(hooks);
  const after = Object.keys(next).length === 0 && action === 'uninstall' ? '' : formatSettings(next);
  // Compared by what they say: hooks that are right already are not written again, however they are laid out.
  const hooksChange = !isDeepStrictEqual(next, hooks);
  const forwarder = action === 'install' ? forwarderState(script, source) : fs.existsSync(script) ? 'other' : 'missing';
  const scriptChanges = forwarder !== (action === 'install' ? 'same' : 'missing');
  if (!hooksChange && !scriptChanges) return void console.log('Nothing to change.');

  if (hooksChange) console.log(`${file}\n\n${colorDiff(lineDiff(before, after))}\n`);
  if (scriptChanges) {
    const what = action === 'uninstall' ? 'is removed' : forwarder === 'missing' ? `is written, from Stellwerk ${VERSION}` : `is replaced by the one of Stellwerk ${VERSION}`;
    console.log(`${script}\nThe forwarder Codex' hooks run ${what}.\n`);
  }
  if (action === 'install' && hooksChange) {
    console.log('Codex runs the forwarder for each event; it passes the event to the hub on 127.0.0.1 with the');
    console.log('hook token from the token file. Without a hub it ends at once and Codex asks as usual.');
  }
  if (!(await confirm(yes))) return void console.log('Nothing changed.');

  if (action === 'install') ensureToken(paths.tokenFile);
  // The forwarder first when installing, last when removing: no hook names one that is not there.
  if (action === 'install' && scriptChanges) {
    writeForwarder(script, source);
    console.log(`Written: ${script}`);
  }
  if (hooksChange) writeHooksFile(file, exists, after);
  if (action === 'uninstall' && removeForwarder(script)) console.log(`Removed: ${script}`);
  if (!hooksChange) return void (action === 'install' && console.log("Codex' hooks stay as they are, so there is nothing to allow again."));
  console.log(
    action === 'install'
      ? 'Restart the Codex app and allow the new hooks there (the hook symbol in the input field, "Review hooks"),\n' +
          "or in Codex' command line with /hooks. Codex runs them only after that, and says nothing until then.\n" +
          'Updates of Stellwerk leave them as they are.'
      : 'Restart the Codex app so that the change applies.',
  );
}

/** Cursor's hooks, as an object in the form Stellwerk knows; {} when the file is not there. Anything else throws. */
function readCursorHooks(file: string): Record<string, unknown> {
  try {
    const settings = readJsonFile(file);
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) throw new Error('it is not a JSON object');
    stellwerkCursorCommands(settings as Record<string, unknown>);
    return settings as Record<string, unknown>;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`Cursor's hooks could not be read (${file}): ${(err as Error).message}`);
  }
}

async function cursor(action: 'install' | 'uninstall', yes: boolean): Promise<void> {
  const paths = defaultPaths();
  const file = cursorHooksFile(paths.cursorHome);
  const source = path.join(ROOT, 'dist', 'cursor', 'hook.js');
  const script = paths.cursorForwarderFile;
  const install = action === 'install';
  if (install && !fs.existsSync(source)) throw new Error('dist/cursor/hook.js is missing. Run "npm run build" first.');
  const exists = fs.existsSync(file);
  const before = exists ? fs.readFileSync(file, 'utf8') : '';
  const hooks = readCursorHooks(file);
  const commands = stellwerkCursorCommands(hooks).map((h) => h.command);
  const next = install ? withStellwerkCursorHooks(hooks, script, forwarderNode(commands, script)) : withoutStellwerkCursorHooks(hooks);
  const after = !install && holdsNothing(next) ? '' : formatSettings(next);
  const hooksChange = install ? !isDeepStrictEqual(next, hooks) : commands.length > 0;
  const forwarder = forwarderThere(script, source);
  const scriptChanges = install ? forwarder !== 'same' : forwarder !== 'missing';
  if (!hooksChange && !scriptChanges) return void console.log('Nothing to change.');

  if (hooksChange) console.log(`${file}\n\n${colorDiff(lineDiff(before, after))}\n`);
  if (scriptChanges) {
    const what = !install ? 'is removed' : forwarder === 'missing' ? `is written, from Stellwerk ${VERSION}` : `is replaced by the one of Stellwerk ${VERSION}`;
    console.log(`${script}\nThe forwarder Cursor's hooks run ${what}.\n`);
  }
  if (install && hooksChange) {
    console.log('Cursor runs the forwarder when you send a prompt and when a turn ends. It tells the hub on 127.0.0.1 the');
    console.log('session, its folder, its model and how the turn ended, and of an answer its end. It decides nothing.');
  }
  if (!(await confirm(yes))) return void console.log('Nothing changed.');

  if (install) ensureToken(paths.tokenFile);
  // The forwarder first when installing, last when removing: no hook names one that is not there.
  if (install && scriptChanges) {
    writeForwarder(script, source);
    console.log(`Written: ${script}`);
  }
  if (hooksChange) writeHooksFile(file, exists, after);
  if (!install && removeForwarder(script)) console.log(`Removed: ${script}`);
  if (hooksChange) console.log('Restart Cursor so that the change applies.');
}

/** As forwarderState, also when this Stellwerk has none to compare with (removing needs none). */
function forwarderThere(script: string, source: string): 'same' | 'other' | 'missing' {
  return fs.existsSync(source) ? forwarderState(script, source) : fs.existsSync(script) ? 'other' : 'missing';
}

/**
 * The Node.js Codex' (and Cursor's) hooks name on macOS and Linux; null on Windows, where it comes from the PATH. One that is
 * named there already and still runs stays: with another one Codex would ask to allow the hooks again.
 */
function forwarderNode(commands: string[], script: string): string | null {
  if (WINDOWS) return null;
  const [named, ...others] = new Set(commands.map((command) => nodeOfCommand(command, script)));
  return named != null && others.length === 0 && isProgram(named) ? named : lastingNode(process.execPath);
}

function isProgram(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Writes Codex' or Cursor's hooks.json, with a backup of the one there; an empty text removes it. */
function writeHooksFile(file: string, exists: boolean, after: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (exists) {
    const backup = `${file}.stellwerk-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
    fs.copyFileSync(file, backup);
    console.log(`Backup: ${backup}`);
  }
  if (after === '') {
    fs.rmSync(file);
    console.log(`Removed: ${file} (it held only Stellwerk's hooks)`);
  } else {
    fs.writeFileSync(file, after);
    console.log(`Written: ${file}`);
  }
}

async function hardware(action: 'install' | 'uninstall', yes: boolean, hubRuns = true): Promise<void> {
  if (process.platform !== 'win32') throw new Error('The hardware monitor is set up on Windows only.');
  if (!isElevated()) throw new Error('Run this in a terminal opened as administrator, with your own account.');
  const paths = defaultPaths();
  const dir = paths.hardwareDir;
  const exe = path.join(dir, LHM_EXE);
  const rule = firewallRuleName(LHM_PORT);
  const restartHub = () => {
    if (!hubRuns) return;
    console.log(`Restart the hub so that the display follows:\n  schtasks /End /TN "${HUB_TASK}"\n  schtasks /Run /TN "${HUB_TASK}"`);
  };

  if (action === 'uninstall') {
    console.log(`Stop LibreHardwareMonitor and remove the task "${HARDWARE_TASK}", the firewall rule "${rule}" and ${dir}.\n`);
    if (!(await confirm(yes))) return void console.log('Nothing changed.');
    if (taskExists(HARDWARE_TASK)) {
      endTask(HARDWARE_TASK);
      deleteTask(HARDWARE_TASK);
    }
    stopProgram(exe);
    removeFirewallRule(LHM_PORT, { quiet: true });
    removeFiles(dir);
    setConfigValue(paths.configFile, 'hardwareMonitor', false);
    fs.rmSync(paths.hardwareStateFile, { force: true });
    console.log('Removed.');
    return restartHub();
  }

  const user = currentUser();
  const task = hardwareTask({ exe, dir });
  console.log(`LibreHardwareMonitor ${LHM_VERSION} for the hardware values:`);
  console.log(`  download    ${LHM_ARCHIVE_URL}`);
  console.log(`  check       SHA-256 ${LHM_ARCHIVE_SHA256}`);
  console.log(`  unpack to   ${dir} (only administrators can change it)`);
  console.log(`  web server  port ${LHM_PORT}, user "${LHM_USER}" with a new random password; the hub reads it from`);
  console.log(`              LibreHardwareMonitor's settings and asks only for data.json`);
  console.log(`  firewall    rule "${rule}": other machines cannot reach port ${LHM_PORT}`);
  console.log(`              (LibreHardwareMonitor ${LHM_VERSION} listens on every network interface)`);
  console.log(`  task        "${HARDWARE_TASK}" for ${user}, minimized to the tray, with administrator rights (it`);
  console.log('              reads the sensors); not at logon: the Stellwerk hub runs it while it runs');
  console.log('Processor temperatures need the PawnIO driver, which you install yourself.\n');
  if (!(await confirm(yes))) return void console.log('Nothing changed.');

  process.stdout.write('Downloading … ');
  const archive = await downloadArchive();
  checkArchive(archive);
  const files = unzip(archive);
  if (!files.some((file) => file.name === LHM_EXE)) throw new Error(`${LHM_EXE} is missing in the archive. Nothing changed.`);
  console.log(`size and SHA-256 match, ${files.length} files.`);

  // A running copy keeps its files open.
  if (taskExists(HARDWARE_TASK)) endTask(HARDWARE_TASK);
  stopProgram(exe);
  const settingsFile = path.join(dir, LHM_SETTINGS_FILE);
  const existing = fs.existsSync(settingsFile) ? parseAppSettings(fs.readFileSync(settingsFile, 'utf8')) : new Map<string, string>();
  installFiles(dir, files, appSettingsXml(lhmSettings(existing, randomBytes(32).toString('hex'))));
  console.log(`Unpacked to ${dir}.`);
  addFirewallRule(LHM_PORT);
  console.log(`Firewall rule "${rule}" added.`);
  registerTask(task.name, taskXml(task, user));
  startTask(HARDWARE_TASK);
  console.log(`Task "${HARDWARE_TASK}" registered and started.`);
  setConfigValue(paths.configFile, 'hardwareMonitor', true);
  // Which version this is, so that a later Stellwerk can tell when a newer one is due.
  fs.writeFileSync(paths.hardwareStateFile, `${JSON.stringify({ version: LHM_VERSION })}\n`);
  restartHub();
}

/** Without a terminal, the lines of standard input, read once: each secret asked for takes the next. */
let pipedLines: string[] | null = null;

/** Reads a secret from the terminal without showing it; from standard input when there is no terminal. */
async function readSecret(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    if (pipedLines === null) {
      let text = '';
      for await (const chunk of stdin) text += String(chunk);
      pipedLines = text.split(/\r?\n/);
    }
    return pipedLines.shift() ?? '';
  }
  process.stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const done = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          done();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          done();
          reject(new Error('Cancelled.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

/** Copies everything the hub prints into a file as well, for the hub started at logon without a window. */
function logToFile(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    if (fs.statSync(file).size > MAX_HUB_LOG_BYTES) fs.renameSync(file, `${file}.1`);
  } catch {
    // No log yet.
  }
  const stream = fs.createWriteStream(file, { flags: 'a', mode: 0o600 });
  stream.write(`--- ${new Date().toISOString()}  Stellwerk ${VERSION}, process ${process.pid}\n`);
  for (const level of ['log', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      stream.write(`${format(...args)}\n`);
    };
  }
}

async function confirm(yes: boolean, question = 'Apply these changes? [y/N] '): Promise<boolean> {
  if (yes) return true;
  if (!process.stdin.isTTY) throw new Error('No terminal to confirm in. Run again with --yes to apply without asking.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

function normalize(text: string): string {
  return text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

function colorDiff(lines: string[]): string {
  if (!process.stdout.isTTY) return lines.join('\n');
  return lines
    .map((line) => (line.startsWith('+ ') ? `\x1b[32m${line}\x1b[0m` : line.startsWith('- ') ? `\x1b[31m${line}\x1b[0m` : line))
    .join('\n');
}

/** Deletes the raw hook log; says when the configuration would have the hub write it again. */
function rawLogDelete(): void {
  const paths = defaultPaths();
  console.log(deleteRawLog(paths.rawLogFile) ? `Deleted ${paths.rawLogFile}.` : 'There is no raw hook log.');
  if (loadConfig(paths.configFile).debugRawLog) {
    console.log('debugRawLog is still true in config.json: set it to false and restart the hub, or it writes the log again.');
  }
}

/**
 * Sets up a downloaded release in a folder of its own and points the logon tasks at it (setup/update.ts),
 * the display on the screen it has now unless another is given.
 */
async function update(zipFile: string | undefined, yes: boolean, screenOption: string | undefined, keepPrevious: boolean): Promise<void> {
  if (!zipFile) throw new Error('Name the release: stellwerk update <stellwerk-X.Y.Z.zip>, with SHA256SUMS next to it.');
  const given = screenNumber(screenOption);
  const paths = defaultPaths();
  const name = path.basename(zipFile);
  const version = releaseVersion(name);
  const sumsFile = path.join(path.dirname(path.resolve(zipFile)), 'SHA256SUMS');
  if (!fs.existsSync(sumsFile)) throw new Error(`${sumsFile} is missing: download it with the release.`);
  const zip = fs.readFileSync(zipFile);
  checkRelease(zip, fs.readFileSync(sumsFile, 'utf8'), name);
  const target = releaseDir(paths.releasesDir, version);
  if (fs.existsSync(target)) throw new Error(`${target} is there already; remove it first to set it up again.`);
  const files = releaseFiles(unzip(zip), version);
  const npmCli = npmOf(process.execPath, fs.existsSync);
  if (npmCli === null) throw new Error(`There is no npm with this Node.js (${process.execPath}).`);
  // The screen before anything changes, so the new version's setup neither fails late nor moves the display.
  // Only a display task Task Scheduler says is not there counts as a first setup; one it cannot read stops.
  const screens = listScreens();
  let current: string | null;
  try {
    current = taskDefinition(DISPLAY_TASK);
  } catch (err) {
    throw new Error(
      `${(err as Error).message}\nNothing was changed: without the display task the update cannot tell the display's screen, ` +
        'nor would the new version be able to replace the task. Run it again once Task Scheduler can read it.',
    );
  }
  const screen = updateScreen(screens, given, current);
  const why = { given: 'as given', kept: 'where it is now', only: 'the only one of 1920×720' }[screen.reason];
  console.log(`Screens:\n${describeScreens(screens)}\nThe display goes full screen on screen ${screen.number} (${why}).\n`);
  const config = loadConfig(paths.configFile);
  const codexHooks = codexHooksFile(paths.codexHome);
  // Codex' hooks must be readable: otherwise the update could not move them, nor tell whether an older
  // release's forwarder is still in use.
  let commands: string[];
  try {
    commands = codexCommands(codexHooks);
  } catch (err) {
    throw new Error(`${(err as Error).message}\nNothing was changed. Repair or remove that file, then run the update again.`);
  }
  // Cursor's too, but only where Stellwerk's forwarder is in place: a broken file of someone who does not show
  // Cursor here is none of the update's business.
  let moveCursor = false;
  if (fs.existsSync(paths.cursorForwarderFile)) {
    try {
      moveCursor = stellwerkCursorCommands(readCursorHooks(cursorHooksFile(paths.cursorHome))).length > 0;
    } catch (err) {
      throw new Error(`${(err as Error).message}\nNothing was changed. Repair or remove that file, then run the update again.`);
    }
  }
  // The new version's own `codex install` renews the forwarder, and changes the hooks only when they need it.
  const moveCodex = commands.length > 0;
  const inPlace = commands.every((command) => command === forwarderCommand(paths.codexForwarderFile));
  // A display moved to another screen has to start again there; on the same screen it reloads by itself. A
  // display task without a full placement gets here only with --screen (updateScreen): where its display
  // is cannot be told, so it starts again on the screen given. Without a task (a first setup) there is none.
  const place = current === null ? null : displayPlacement(current);
  const chosen = screens[screen.number - 1]!;
  const moveDisplay =
    current !== null &&
    (place === null || place.x !== chosen.x || place.y !== chosen.y || place.width !== chosen.width || place.height !== chosen.height);
  const previous = keepPrevious ? [] : previousReleases(fs.existsSync(paths.releasesDir) ? fs.readdirSync(paths.releasesDir) : [], version);
  console.log(`${name} matches SHA256SUMS. It goes to ${target}, with "npm ci --omit=dev" there. Then:`);
  console.log('  - the logon tasks start it;');
  if (moveCodex) {
    console.log(
      inPlace
        ? "  - the forwarder of Codex' hooks is replaced by its own;"
        : "  - Codex' hooks run its forwarder, from now on in the same place in every version (allow them in Codex once more);",
    );
  }
  if (moveCursor) console.log("  - the forwarder of Cursor's hooks is replaced by its own;");
  console.log(
    moveDisplay
      ? `  - the hub (task "${HUB_TASK}") is started again from it, and the display (task "${DISPLAY_TASK}") on screen ${screen.number};`
      : `  - the hub (task "${HUB_TASK}") is started again from it, and the display loads the new page by itself;`,
  );
  if (previous.length > 0) console.log(`  - the previous ${previous.length === 1 ? 'release goes' : 'releases go'}: ${previous.join(', ')} (keep with --keep-previous).`);
  console.log('');
  if (!(await confirm(yes))) return void console.log('Nothing changed.');
  for (const file of files) {
    const to = path.join(target, file.path);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, file.data);
  }
  // Fixed arguments, no shell: npm through the Node.js that runs this, then the new version's own setup.
  const cli = path.join(target, 'dist', 'cli.js');
  runStep(process.execPath, [npmCli, 'ci', '--omit=dev'], target);
  runStep(process.execPath, [cli, 'autostart', 'install', '--yes', '--screen', String(screen.number)], target);
  const hooksBefore = moveCodex ? fs.readFileSync(codexHooks, 'utf8') : '';
  if (moveCodex) runStep(process.execPath, [cli, 'codex', 'install', '--yes'], target);
  // A release from before 0.22.0 has none: the forwarder stays, and its reports find nobody.
  if (moveCursor && fs.existsSync(path.join(target, 'dist', 'cursor', 'hook.js'))) runStep(process.execPath, [cli, 'cursor', 'install', '--yes'], target);
  const hooksChanged = moveCodex && fs.readFileSync(codexHooks, 'utf8') !== hooksBefore;
  await restartHub(config.port, paths.hubLogFile);
  if (moveDisplay) {
    try {
      await restartDisplay(paths.displayProfileDir);
    } catch (err) {
      throw new Error(`Stellwerk ${version} runs, but the display is not on screen ${screen.number} yet. ${(err as Error).message}`);
    }
  }
  console.log(
    moveDisplay
      ? `Stellwerk ${version} runs; the display started again on screen ${screen.number}.`
      : `Stellwerk ${version} runs; the display loads the new page by itself when it is open.`,
  );
  if (hooksChanged) {
    console.log("Restart the Codex app and allow the changed hooks there (the hook symbol in the input field), or in Codex' command line with /hooks.");
    console.log('Until then Codex does not run them, and says nothing about it.');
  }
  for (const folder of previous) removeRelease(path.join(paths.releasesDir, folder), codexHooks);
}

/**
 * Stellwerk's commands in Codex' hooks; none when the file is not there. A file that cannot be read or is no
 * JSON object throws: it may still name a forwarder.
 */
function codexCommands(file: string): string[] {
  let settings: unknown;
  try {
    settings = readJsonFile(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    const message = (err as Error).message;
    throw new Error(`Codex' hooks could not be read: ${message.includes(file) ? message : `${file}: ${message}`}`);
  }
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new Error(`Codex' hooks could not be read: ${file} is not a JSON object.`);
  }
  return stellwerkCodexCommands(settings as Record<string, unknown>);
}

/** A previous release, unless something may still use it: Codex' hooks, or this very command's folder. */
function removeRelease(dir: string, codexHooks: string): void {
  let commands: string[];
  try {
    commands = codexCommands(codexHooks);
  } catch (err) {
    // Not to be told: it may still run this release's forwarder.
    return void console.log(`${dir} stays: ${(err as Error).message}`);
  }
  const still = commands.some((command) => command.toLowerCase().includes(dir.toLowerCase()));
  if (still || isInside(process.cwd(), dir)) {
    return void console.log(`${dir} stays: ${still ? "Codex' hooks still run its forwarder" : 'this command runs in it'}.`);
  }
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    console.log(`Removed ${dir}.`);
  } catch (err) {
    console.log(`${dir} stays (${(err as Error).message}); remove it yourself.`);
  }
}

/**
 * The hub task ended and started again, from the version its task now names. Waits until the port is free
 * (the hub follows its task within seconds, --exit-with-parent) and until the new hub answers on it.
 */
/**
 * Starts or stops Stellwerk through its tasks, in order: the hub first, then the display; stopping the other
 * way round. The hub runs and ends LibreHardwareMonitor itself; stopping ends its task as well, in case the
 * hub could not.
 */
async function setup(yes: boolean, screenOption: string | undefined): Promise<void> {
  const paths = defaultPaths();
  let n = 0;
  const step = (title: string) => console.log(`\n== ${++n}. ${title}\n`);
  step("Claude Code's hooks");
  await hooks('install', DEFAULT_SETTINGS_FILE, yes);
  step('Start with Windows: the hub and the display');
  await autostart('install', yes, screenOption);
  step("Codex' hooks");
  if (fs.existsSync(paths.codexHome)) await codex('install', yes);
  else console.log(`Codex is not used here (no ${paths.codexHome}): its hooks are left out.`);
  step("Cursor's hooks");
  if (fs.existsSync(paths.cursorHome)) await cursor('install', yes);
  else console.log(`Cursor is not used here (no ${paths.cursorHome}): its hooks are left out.`);
  step('As administrator: the firewall rule and LibreHardwareMonitor');
  if (isElevated()) {
    firewall('install');
    await hardware('install', yes);
  } else {
    console.log('This terminal has no administrator rights. In one that has, run:');
    console.log('  stellwerk install            (the firewall rule for the hub\'s port)');
    console.log('  stellwerk hardware install   (processor, graphics card and memory, if you want them)');
  }
  step('Start');
  await control('start');
  step('How it stands');
  await status();
}

async function teardown(yes: boolean): Promise<void> {
  const paths = defaultPaths();
  const config = loadConfig(paths.configFile);
  let n = 0;
  const step = (title: string) => console.log(`\n== ${++n}. ${title}\n`);
  step('Stop');
  if (taskExists(HUB_TASK)) await control('stop');
  else if (await listening(config.port)) console.log(`A hub not started by its task listens on ${HOST}:${config.port}. Stop it (Ctrl+C in its window).`);
  else console.log('Stellwerk does not run.');
  step('Start with Windows: the hub and the display');
  await autostart('uninstall', yes, undefined);
  step("Claude Code's hooks");
  await hooks('uninstall', DEFAULT_SETTINGS_FILE, yes);
  step("Codex' hooks");
  if (fs.existsSync(paths.codexHome)) await codex('uninstall', yes);
  else console.log(`Codex is not used here (no ${paths.codexHome}).`);
  step("Cursor's hooks");
  if (fs.existsSync(paths.cursorHome)) await cursor('uninstall', yes);
  else console.log(`Cursor is not used here (no ${paths.cursorHome}).`);

  // Tokens and keys go only when asked here, never with --yes: making them again takes their sites.
  step('The GitHub token, the API key of Uptime Kuma and the calendars');
  const calendars = fs.existsSync(paths.calendarsFile) ? readCalendarSources(paths.calendarsFile).map((c) => c.name) : [];
  const secrets = [
    { name: 'the GitHub token', commands: ['stellwerk github remove'], remove: () => removeGitHubToken(paths.githubTokenFile), file: paths.githubTokenFile },
    { name: 'the API key of Uptime Kuma', commands: ['stellwerk kuma remove'], remove: () => removeUptimeKumaKey(paths.uptimeKumaKeyFile), file: paths.uptimeKumaKeyFile },
    {
      name: 'the calendars',
      commands: calendars.map((c) => `stellwerk calendar remove "${c}"`),
      remove: () => calendars.forEach((c) => removeCalendarSource(paths.calendarsFile, c)),
      file: paths.calendarsFile,
    },
  ].filter((secret) => fs.existsSync(secret.file));
  const names = secrets.map((secret) => secret.name).join(', ').replace(/, ([^,]*)$/, ' and $1');
  if (secrets.length === 0) console.log('There is none of them.');
  else if (!yes && process.stdin.isTTY && (await confirm(false, `Remove ${names} as well? [y/N] `))) {
    for (const secret of secrets) secret.remove();
    console.log(`Removed ${names}.`);
  } else {
    console.log(`Kept ${names}${yes ? ' (--yes keeps tokens and keys)' : ''}. Remove with:`);
    for (const command of secrets.flatMap((secret) => secret.commands)) console.log(`  ${command}`);
  }

  step('As administrator: LibreHardwareMonitor and the firewall rule');
  const hardwareSetUp = config.hardwareMonitor || taskExists(HARDWARE_TASK) || fs.existsSync(paths.hardwareDir);
  if (isElevated()) {
    if (hardwareSetUp) await hardware('uninstall', yes, false);
    else console.log('LibreHardwareMonitor is not set up here.');
    try {
      firewall('uninstall');
    } catch (err) {
      console.log(`No firewall rule removed: ${(err as Error).message.split('\n')[0]}`);
    }
  } else {
    console.log('This terminal has no administrator rights. In one that has, run:');
    if (hardwareSetUp) console.log('  stellwerk hardware uninstall   (LibreHardwareMonitor, its task and its firewall rule)');
    console.log("  stellwerk uninstall            (the firewall rule for the hub's port)");
  }

  step('What stays');
  const configDir = path.dirname(paths.configFile);
  const dataDir = path.dirname(paths.tokenFile);
  console.log(`The settings, the hook token, the audit log and the releases stay in\n  ${configDir}\n  ${dataDir}`);
  console.log('To remove them as well, and the command if you made it available with npm link:');
  console.log(`  Remove-Item -Recurse "${dataDir}", "${configDir}"`);
  console.log('  npm rm -g stellwerk');
}

async function status(): Promise<void> {
  const paths = defaultPaths();
  const config = loadConfig(paths.configFile);
  const lines: Array<{ ok: boolean; text: string }> = [];
  const note = (ok: boolean, text: string) => void lines.push({ ok, text });
  /** Each part on its own: one that cannot be read is said, the others still are. */
  const part = async (name: string, check: () => void | Promise<void>) => {
    try {
      await check();
    } catch (err) {
      note(false, `${name}: ${(err as Error).message}`);
    }
  };
  let target: string | null = null;
  /** The version the hub runs, or would. */
  let hubVersion: string | null = null;

  await part('Hub', async () => {
    const answers = await listening(config.port);
    if (!WINDOWS) {
      note(answers, answers ? `Hub: answers on ${HOST}:${config.port}` : `Hub: does not answer on ${HOST}:${config.port}. Start it in a terminal that stays open: ${START_HUB}`);
      return note(true, `Network: the hub listens on ${HOST} only, which other computers cannot reach; here that is the only layer, without a firewall rule`);
    }
    const running = runningVersion(paths.hubLogFile);
    hubVersion = answers ? running : null;
    note(answers, answers ? `Hub: answers on ${HOST}:${config.port}${running ? `, Stellwerk ${running}` : ''}` : `Hub: does not answer on ${HOST}:${config.port}. Start it: stellwerk start`);
    const state = taskState(HUB_TASK);
    if (state === 'missing') return note(false, `Task "${HUB_TASK}": missing. Set Stellwerk up: stellwerk autostart install`);
    target = releaseOf(taskDefinition(HUB_TASK));
    hubVersion ??= target;
    note(true, `Task "${HUB_TASK}": ${state}, starts ${target ? `releases\\stellwerk-${target}` : 'a build outside the releases folder'}`);
    if (answers && running && target && running !== target) note(false, `The hub runs ${running}, its task starts ${target}: stellwerk restart`);
  });

  /**
   * What is wrong with the forwarder an agent's hooks run; null when it is the right one. The newer of the hub's
   * version and this one decides: npm link may still be on the version before. A hub of an older version takes the
   * newer forwarder's events as well, unless it is from before 0.17.0: it does not know the hooks' own token and
   * needs the forwarder of its time.
   */
  const forwarderTrouble = (agent: 'codex' | 'cursor', script: string): string | null => {
    const version: string | null = target;
    const newer = version !== null && !olderThan(version, VERSION);
    const release = version !== null && (newer || beforeOwnToken(version)) ? path.join(releaseDir(paths.releasesDir, version), 'dist', agent, 'hook.js') : null;
    const fromRelease = release !== null && fs.existsSync(release);
    const state = forwarderState(script, fromRelease ? release : path.join(ROOT, 'dist', agent, 'hook.js'));
    const from = fromRelease && version !== VERSION ? ` from ${version}` : '';
    if (state === 'missing') return `the hooks run ${script}, which is not there. Run stellwerk ${agent} install${from}`;
    if (state === 'other') return `${script} is not the forwarder of ${fromRelease ? version : VERSION}. Run stellwerk ${agent} install${from}`;
    return null;
  };

  await part('Display', () => {
    const file = paths.displayStartFile;
    if (fs.existsSync(file)) note(true, `Display: its start file is ${file}${WINDOWS ? '' : ' (open it in Chrome or Edge)'}`);
    else note(true, 'Display: the hub writes its start file when it starts for the first time');
    if (!WINDOWS) return;
    const state = taskState(DISPLAY_TASK);
    if (state === 'missing') return note(false, `Task "${DISPLAY_TASK}": missing. Set Stellwerk up: stellwerk autostart install`);
    const open = edgeWithProfile(paths.displayProfileDir) > 0;
    note(open, open ? `Display: open (task ${state})` : `Display: closed (task ${state}). Open it: stellwerk start`);
  });

  await part('Hardware', async () => {
    if (!WINDOWS) return note(true, 'Hardware: its values come on Windows only so far');
    if (!config.hardwareMonitor) return note(true, 'Hardware: not set up (stellwerk hardware install, as administrator)');
    const state = taskState(HARDWARE_TASK);
    if (state === 'missing') return note(false, `Task "${HARDWARE_TASK}": missing. Run stellwerk hardware install as administrator`);
    const task = taskDefinition(HARDWARE_TASK) ?? '';
    const set = /LibreHardwareMonitor (\d+\.\d+\.\d+)/.exec(task)?.[1] ?? null;
    const answers = await listening(LHM_PORT);
    note(answers, `Hardware: LibreHardwareMonitor ${set ?? '(version not known)'} ${answers ? 'answers' : 'does not answer'} on port ${LHM_PORT} (task ${state})`);
    if (set !== LHM_VERSION) note(false, `This Stellwerk pins LibreHardwareMonitor ${LHM_VERSION}: run stellwerk hardware install as administrator`);
    if (/<LogonTrigger[\s/>]/.test(task)) note(false, 'Its task still starts at logon by itself: run stellwerk hardware install as administrator once');
  });

  await part('Claude Code', () => {
    const settings = fs.existsSync(DEFAULT_SETTINGS_FILE) ? (readJsonFile(DEFAULT_SETTINGS_FILE) as Record<string, unknown>) : {};
    const handlers = Object.values((settings.hooks ?? {}) as Record<string, Array<{ hooks?: unknown[] }>>)
      .flatMap((groups) => (Array.isArray(groups) ? groups : []).flatMap((group) => group.hooks ?? []))
      .filter(isStellwerkHandler) as Array<{ headers?: Record<string, string> }>;
    if (handlers.length === 0) return note(false, 'Claude Code: no Stellwerk hooks. Run stellwerk hooks install');
    const events = (settings.hooks ?? {}) as Record<string, Array<{ hooks?: unknown[] }>>;
    const absent = Object.keys(stellwerkHooks(0, '')).filter(
      (event) =>
        !(Array.isArray(events[event]) ? events[event] : []).some((group) =>
          // The hook for questions does not stand in for the one for permissions.
          (group.hooks ?? []).some((h) => isStellwerkHandler(h) && !(h as { url: string }).url.endsWith(QUESTION_HOOK_PATH)),
        ),
    );
    if (!WINDOWS && sandboxWithoutHub(settings)) {
      note(false, `Claude Code: its sandbox is on and does not list the hub, which can keep the hooks from it. Add "${HOST}" to sandbox.network.allowedDomains in ${DEFAULT_SETTINGS_FILE}`);
    }
    if (absent.length > 0) note(false, `Claude Code: no hook for ${absent.join(', ')} yet, new in this version. Run stellwerk hooks install`);
    const asks = (handlers as Array<{ url?: string }>).some((h) => h.url?.endsWith(QUESTION_HOOK_PATH));
    if (!asks) note(false, 'Claude Code: no hook for questions yet, so they can be answered only in the app. Run stellwerk hooks install');
    const withApp = handlers.every((h) => h.headers?.['X-Stellwerk-App-Session'] !== undefined);
    note(withApp, withApp ? `Claude Code: ${handlers.length} hooks, with the app's session id` : 'Claude Code: hooks without the app\'s session id. Run stellwerk hooks install');
    if (withApp && !handlers.every((h) => h.headers?.['X-Stellwerk-T3-Thread'] !== undefined)) note(false, 'Claude Code: the hooks do not name the thread in T3 Code yet, new in 0.21.0. Run stellwerk hooks install');
    // A hub from before 0.17.0 turns the hooks' own token away: the hub comes first, then the hooks.
    if (beforeOwnToken(hubVersion)) {
      return note(false, `Claude Code: the hub is ${hubVersion}, older than this command (${VERSION}). Run stellwerk update first, then stellwerk hooks install`);
    }
    const secret = readToken(paths.tokenFile);
    if (secret === null) return note(false, `Claude Code: there is no token yet. Start the hub once (${START_HUB}), then run stellwerk hooks install`);
    const carried = handlers.map((h) => h.headers?.Authorization ?? '');
    const own = carried.every((value) => value === `Bearer ${hookToken(secret)}`);
    if (own) note(true, 'Claude Code: the hooks carry their own token, which can only report');
    else if (carried.some((value) => value.includes(TOKEN_ENV))) note(false, `Claude Code: the hooks take the token from ${TOKEN_ENV}, which every program gets. Run stellwerk hooks install`);
    else note(false, "Claude Code: the hooks carry another token than the hub's. Run stellwerk hooks install");
    if (own && WINDOWS && getUserEnv(TOKEN_ENV) !== null) note(false, `Claude Code: ${TOKEN_ENV} is still set and no longer needed. Run stellwerk hooks install`);
  });

  await part('Codex', () => {
    const commands = codexCommands(codexHooksFile(paths.codexHome));
    if (commands.length === 0) return note(true, 'Codex: no Stellwerk hooks (stellwerk codex install, if you use Codex)');
    const script = paths.codexForwarderFile;
    const elsewhere = commands.find((command) => (WINDOWS ? command !== forwarderCommand(script) : nodeOfCommand(command, script) === null));
    if (elsewhere !== undefined) {
      const release = releaseOf(elsewhere);
      return note(false, `Codex: the hooks run ${release ? `the forwarder of ${release}` : 'another forwarder'}, not ${script}. Run stellwerk codex install`);
    }
    const gone = WINDOWS ? undefined : commands.map((command) => nodeOfCommand(command, script)).find((node) => node !== null && !isProgram(node));
    if (gone !== undefined) return note(false, `Codex: the hooks run with ${gone}, which is not there any more. Run stellwerk codex install, then allow the hooks in Codex again`);
    const trouble = forwarderTrouble('codex', script);
    if (trouble !== null) return note(false, `Codex: ${trouble}`);
    note(true, `Codex: ${commands.length} hooks run ${script}. Whether they are allowed only Codex tells (/hooks)`);
  });

  await part('Cursor', () => {
    const hooks = stellwerkCursorCommands(readCursorHooks(cursorHooksFile(paths.cursorHome)));
    if (hooks.length === 0) return note(true, 'Cursor: no Stellwerk hooks (stellwerk cursor install, if you use Cursor)');
    const script = paths.cursorForwarderFile;
    const absent = CURSOR_EVENTS.filter((event) => !hooks.some((h) => h.event === event));
    if (absent.length > 0) return note(false, `Cursor: no hook for ${absent.join(', ')}. Run stellwerk cursor install`);
    if (hooks.some(({ command }) => (WINDOWS ? command !== forwarderCommand(script) : nodeOfCommand(command, script) === null))) {
      return note(false, `Cursor: the hooks run another forwarder, not ${script}. Run stellwerk cursor install`);
    }
    const gone = WINDOWS ? undefined : hooks.map(({ command }) => nodeOfCommand(command, script)).find((node) => node !== null && !isProgram(node));
    if (gone !== undefined) return note(false, `Cursor: the hooks run with ${gone}, which is not there any more. Run stellwerk cursor install`);
    if (olderThan(hubVersion, '0.22.0')) return note(false, `Cursor: the hub is ${hubVersion}, which does not know Cursor yet. Run stellwerk update first`);
    const trouble = forwarderTrouble('cursor', script);
    if (trouble !== null) return note(false, `Cursor: ${trouble}`);
    note(true, `Cursor: ${hooks.length} hooks run ${script}`);
  });

  await part('T3 Code', () => {
    const t3 = config.t3Code;
    note(true, t3 ? `T3 Code: a tap opens its threads ${t3.open === 'app' ? 'in its desktop app' : `in the browser, at ${HOST}:${t3.port}`}` : 'T3 Code: a tap opens no threads (stellwerk t3code install, if you use T3 Code)');
  });

  await part('Calendars', () => {
    const sources = readCalendarSources(paths.calendarsFile);
    note(true, sources.length === 0 ? 'Calendars: none (stellwerk calendar add, if you want them on the second page)' : `Calendars: ${sources.map((s) => s.name).join(', ')}`);
  });

  for (const line of lines) console.log(`${line.ok ? 'ok' : '!!'}  ${line.text}`);
  const due = lines.filter((l) => !l.ok).length;
  console.log(due === 0 ? '\nAll is well.' : `\n${due} ${due === 1 ? 'thing needs' : 'things need'} doing (marked !!).`);
  if (due > 0) process.exitCode = 1;
}

/** Whether a hub of this version takes only the secret of the token file from the hooks, not their own token. */
function beforeOwnToken(version: string | null): boolean {
  return olderThan(version, '0.17.0');
}

function olderThan(version: string | null, than: string): boolean {
  return version !== null && version.localeCompare(than, 'en', { numeric: true }) < 0;
}

/** The version of the hub that started last, from its log ("--- <time>  Stellwerk X.Y.Z, process N"). */
function runningVersion(logFile: string): string | null {
  if (!fs.existsSync(logFile)) return null;
  const starts = [...fs.readFileSync(logFile, 'utf8').matchAll(/^--- \S+\s+Stellwerk (\d+\.\d+\.\d+), process \d+/gm)];
  return starts.at(-1)?.[1] ?? null;
}

/** The release a task or a hook runs from, by its folder (releases\stellwerk-X.Y.Z\…). */
function releaseOf(text: string | null): string | null {
  return /releases[\\/]stellwerk-(\d+\.\d+\.\d+)[\\/]/.exec(text ?? '')?.[1] ?? null;
}

/** The pinned LibreHardwareMonitor, when `hardware install` set up an older one (it notes its version). */
function hardwareDue(file: string): string | null {
  try {
    const { version } = JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: unknown };
    return typeof version === 'string' && version !== LHM_VERSION ? LHM_VERSION : null;
  } catch {
    return null;
  }
}

async function control(what: 'start' | 'stop' | 'restart'): Promise<void> {
  const paths = defaultPaths();
  const config = loadConfig(paths.configFile);
  const display = taskExists(DISPLAY_TASK);
  if (!taskExists(HUB_TASK)) throw new Error(`The task "${HUB_TASK}" is missing. Set Stellwerk up first: stellwerk autostart install`);
  if (what !== 'start') {
    if (display) endTask(DISPLAY_TASK);
    endTask(HUB_TASK);
    if (!(await within(HUB_STOP_MS, async () => !(await listening(config.port))))) {
      throw new Error(`A hub not started by its task still listens on ${HOST}:${config.port}. Stop it (Ctrl+C in its window).`);
    }
    if (config.hardwareMonitor && taskExists(HARDWARE_TASK)) endTask(HARDWARE_TASK);
    console.log('Stellwerk stopped: the hub, the display and LibreHardwareMonitor.');
    if (what === 'stop') return;
  }
  if (!(await listening(config.port))) startTask(HUB_TASK);
  if (!(await within(HUB_START_MS, () => listening(config.port)))) throw new Error(`The hub did not start; its messages are in ${paths.hubLogFile}.`);
  if (display) startTask(DISPLAY_TASK);
  console.log(
    `Stellwerk runs on ${HOST}:${config.port}${display ? ', the display opens' : ''}${config.hardwareMonitor ? ', LibreHardwareMonitor starts with the hub' : ''}.`,
  );
}

async function restartHub(port: number, logFile: string): Promise<void> {
  endTask(HUB_TASK);
  if (!(await within(HUB_STOP_MS, async () => !(await listening(port))))) {
    throw new Error(
      `A hub not started by its task still listens on ${HOST}:${port}. Stop it (Ctrl+C in its window), then: schtasks /Run /TN "${HUB_TASK}"`,
    );
  }
  startTask(HUB_TASK);
  if (!(await within(HUB_START_MS, () => listening(port)))) throw new Error(`The hub did not start again; its messages are in ${logFile}.`);
}

/**
 * The display task ended and run again, so its Edge opens on the screen its task now names. Waits until the
 * Edge of the display's own profile is gone (other Edge windows are not touched): an Edge still running with
 * that profile would only open a window in itself, where it was.
 */
async function restartDisplay(profileDir: string): Promise<void> {
  const run = `schtasks /Run /TN "${DISPLAY_TASK}"`;
  endTask(DISPLAY_TASK);
  let closed: boolean;
  try {
    closed = await within(DISPLAY_STOP_MS, async () => edgeWithProfile(profileDir) === 0);
  } catch (err) {
    throw new Error(`Whether it closed could not be told: ${(err as Error).message} Close it if it is open (Alt+F4 on the display), then: ${run}`);
  }
  if (!closed) throw new Error(`Its Edge (profile ${profileDir}) did not close. Close it (Alt+F4 on the display), then: ${run}`);
  try {
    startTask(DISPLAY_TASK);
  } catch (err) {
    throw new Error(`Its task did not run: ${(err as Error).message.trim()} Start it: ${run}`);
  }
}

/** How long the display's Edge may take to close after its task ended. */
const DISPLAY_STOP_MS = 15_000;

/** How long the hub may take to follow its ended task, and to start. */
const HUB_STOP_MS = 10_000;
const HUB_START_MS = 20_000;

/** Whether something answers on the hub's port. */
function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

async function within(ms: number, test: () => Promise<boolean>): Promise<boolean> {
  const end = Date.now() + ms;
  for (;;) {
    if (await test()) return true;
    if (Date.now() >= end) return false;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function runStep(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${args.slice(1).join(' ')} in ${cwd} failed (${result.status ?? result.error?.message}).`);
}

// Last, so that every constant above is set before a command uses it.
main().catch((err: Error) => {
  console.error(err.message);
  process.exitCode = 1;
});
