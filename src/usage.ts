// What `stellwerk --help` says: the commands this system has, with the places its files have here. Setting
// Stellwerk up in one go, its start at logon, `update`, the firewall rule and the hardware values are for
// Windows so far (stage 7 of the roadmap); on macOS and Linux each of them says the way by hand.
//
// SPDX-License-Identifier: Apache-2.0

import path from 'node:path';
import { HOST, type Paths } from './config.ts';
import { shellQuoted } from './setup/codex-settings.ts';
import { LHM_VERSION } from './setup/hardware.ts';

const WINDOWS = 'windows';
const EVERYWHERE = 'everywhere';

/** The commands in the order they are listed; `data` and `config` name a file in Stellwerk's two folders. */
function commands(data: (name: string) => string): Array<[where: string, text: string]> {
  return [
    [EVERYWHERE, `  stellwerk serve [--debug-raw] [--simulate-hang] [--log-file <file>] [--exit-with-parent]
      Start the hub on ${HOST}. Then open the display with its start file, which only
      you can read: ${data('display.html')}`],
    [WINDOWS, `  stellwerk setup [--yes] [--screen <number>]
      Set Stellwerk up in one go, each step asking first: Claude Code's hooks, the start with Windows,
      Codex' and Cursor's hooks (when they are used here), and as administrator the firewall rule and
      LibreHardwareMonitor (without administrator rights it names those two commands); then it starts
      Stellwerk and says how it stands.
  stellwerk teardown [--yes]
      Remove Stellwerk in one go, each step asking first: it stops Stellwerk, removes the start with
      Windows and the hooks of Claude Code, Codex and Cursor, the GitHub token, the API key of Uptime Kuma and
      the calendars only if you say so (never with --yes), and as administrator LibreHardwareMonitor and the firewall
      rule (without administrator rights it names those commands). Settings, the hook token, the audit
      log and the releases stay; it names the command that removes them.
  stellwerk status
      What runs and what is set up: the hub and the release its task starts, the display,
      LibreHardwareMonitor, the hooks of Claude Code, Codex and Cursor. Changes nothing; ends with 1 when
      something needs doing, and says what.
  stellwerk start
  stellwerk stop
  stellwerk restart
      Start or stop Stellwerk through its logon tasks: the hub (which runs LibreHardwareMonitor while it
      runs, when it is set up) and the display; restart does both, the hub again from its task.`],
    ['elsewhere', `  stellwerk status
      What runs and what is set up: the hub, where the display's start file is, the hooks of Claude Code,
      Codex and Cursor, the calendars. Changes nothing; ends with 1 when something needs doing, and says what.`],
    [EVERYWHERE, `  stellwerk hooks install [--yes] [--settings <file>]
      Add Stellwerk's hooks to Claude Code's settings, with a token that can only report events.
  stellwerk hooks uninstall [--yes] [--settings <file>]
      Remove exactly these hooks.`],
    [WINDOWS, `  stellwerk install
      Add a Windows Firewall rule that blocks the port for other machines (as administrator).
  stellwerk uninstall
      Remove that rule (as administrator).
  stellwerk autostart install [--yes] [--screen <number>]
      Start the hub (without a window) and the display (full screen on the 1920x720 screen,
      or the one given) at logon, through two Task Scheduler tasks.
  stellwerk autostart uninstall [--yes]
      Remove these tasks.`],
    [EVERYWHERE, `  stellwerk github token [--owner <name>]
      Show the owner's open pull requests: asks for a read-only fine-grained token
      (input hidden), tries it once against api.github.com and keeps it for the hub.
  stellwerk github remove
      Forget the GitHub token; the hub then opens no connection to GitHub.
  stellwerk kuma key [--url <address>]
      Show Uptime Kuma's monitors: asks for an API key of Uptime Kuma (input hidden), tries it
      once against the address's /metrics and keeps both for the hub.
  stellwerk kuma remove
      Forget the API key; the hub then opens no connection to Uptime Kuma.
  stellwerk calendar add <name> [--user <user>]
      Show a calendar or task list on the display's second page: asks for its link for subscribing
      (iCalendar, https or webcal; input hidden), with --user also for an app password (a Nextcloud
      list), tries it once and keeps it for the hub, readable by you only.
  stellwerk calendar remove <name>
      Forget that calendar.
  stellwerk calendar list
      The calendars set up, by name and host; never their links.`],
    [WINDOWS, `  stellwerk hardware install [--yes]
      Show processor, graphics card and memory: set up LibreHardwareMonitor ${LHM_VERSION} from its
      official release (checked by SHA-256) with a password, a firewall rule and a logon task
      (as administrator).
  stellwerk hardware uninstall [--yes]
      Remove it again (as administrator).`],
    [EVERYWHERE, `  stellwerk codex install [--yes]
      Show Codex' sessions and approvals too: add Stellwerk's hooks to Codex' hooks.json and
      the forwarder they run to ${data('codex')}. Then restart the Codex app and allow
      the hooks there, once: updates leave them as they are.
  stellwerk codex uninstall [--yes]
      Remove exactly these hooks and the forwarder.
  stellwerk cursor install [--yes]
      Show Cursor's sessions too, whether they work or are done, without approvals: add Stellwerk's
      hooks to Cursor's hooks.json and the forwarder they run to ${data('cursor')}.
      Then restart Cursor.
  stellwerk cursor uninstall [--yes]
      Remove exactly these hooks and the forwarder.
  stellwerk t3code install [--open app|browser] [--port <number>]
      Let a tap open the threads of T3 Code, in its desktop app or in the browser: asks T3 Code once,
      while it runs on this computer, for the id of its environment. Its sessions show without this.
  stellwerk t3code uninstall
      Forget it again.
  stellwerk raw-log delete
      Delete the raw hook log (debug-raw.jsonl), which holds prompts and code.`],
    [WINDOWS, `  stellwerk update <stellwerk-X.Y.Z.zip> [--yes] [--screen <number>] [--keep-previous]
      Set up a downloaded release (SHA256SUMS next to it): check it against SHA256SUMS, unpack it to
      ${data('releases')}, install its dependencies there and point the logon tasks at it;
      renew the forwarders of Codex' and Cursor's hooks, start the hub again from it and remove the previous releases
      (unless --keep-previous). On its screen the display loads the new page by itself.
      The display stays on its screen, or goes to the one given (it is then started again there);
      when its screen is gone (or on a first setup, the 1920x720 screen cannot be told), nothing
      changes until one is given. When Task Scheduler cannot read the display task, or the
      hooks.json of Codex or of Cursor cannot be read, nothing changes at all.`],
  ];
}

export function usage(version: string, platform: NodeJS.Platform, paths: Paths): string {
  const windows = platform === 'win32';
  const data = (name: string) => (windows ? `%LOCALAPPDATA%\\stellwerk\\${name}` : path.join(path.dirname(paths.tokenFile), name));
  const here = commands(data).filter(([where]) => where === EVERYWHERE || (where === WINDOWS) === windows);
  return `Stellwerk ${version}: a signal box for your AI agents

Usage:
${here.map(([, text]) => text).join('\n')}
${windows ? '' : `
Only on Windows so far: setup, teardown, start, stop, restart, autostart, update, hardware and the firewall
rule (install, uninstall). Here each of them says the way by hand.
`}
Configuration: ${windows ? '%APPDATA%\\stellwerk\\config.json' : paths.configFile}. Every setting is described in the README,
section "Configuration".
`;
}

/** For a command that is for Windows only so far: what to do on macOS and Linux instead; null for all others. */
export function byHand(command: string | undefined, paths: Paths): string | null {
  const run = 'stellwerk serve, in a terminal that stays open (Ctrl+C ends it)';
  switch (command) {
    case 'setup':
      return `Stellwerk is set up by hand on macOS and Linux so far:
  stellwerk hooks install   (Claude Code)
  stellwerk codex install   (Codex, if you use it)
  stellwerk cursor install  (Cursor, if you use it)
  stellwerk serve           (in a terminal that stays open)
Then open the display with its start file, in Chrome or Edge:
  ${paths.displayStartFile}`;
    case 'autostart':
      return `There is no start at logon on macOS and Linux yet. Start the hub by hand: ${run}.`;
    case 'start':
      return `There is no start at logon on macOS and Linux yet, so nothing to start here. Start the hub by hand: ${run}.`;
    case 'restart':
      return 'The hub runs in its terminal on macOS and Linux: end it there with Ctrl+C and start it again with stellwerk serve.';
    case 'stop':
      return 'The hub runs in its terminal on macOS and Linux: end it there with Ctrl+C.';
    case 'update':
      return `On macOS and Linux a new release is set up by hand so far. Check the zip against SHA256SUMS, unpack it, and in its folder:
  npm ci --omit=dev
  npm link
Then end the hub with Ctrl+C and start it again: stellwerk serve. stellwerk status says whether the hooks need to be renewed.`;
    case 'teardown':
      return `On macOS and Linux Stellwerk is removed by hand so far. End the hub with Ctrl+C, then:
  stellwerk hooks uninstall
  stellwerk codex uninstall
  stellwerk cursor uninstall
  npm rm -g stellwerk
The settings, tokens, keys and logs stay until you remove them:
  rm -r ${[...new Set([path.dirname(paths.tokenFile), path.dirname(paths.configFile)])].map(shellQuoted).join(' ')}`;
    case 'install':
    case 'uninstall':
      return `The firewall rule is for Windows. On macOS and Linux the hub listens on ${HOST} only as well, which other computers cannot reach.`;
    case 'hardware':
      return 'The hardware values come on Windows only so far.';
    default:
      return null;
  }
}
