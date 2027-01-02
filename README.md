# Stellwerk

A signal box for your AI agents: a desk display for a wide second screen (made for 1920×720, ready
for touch) that shows every running Claude Code and Codex session and lets you answer their permission
requests right there. Like a dispatcher who sees every train on the track diagram and sets the signals.

![The display at 1920×720: on the left the sessions with how full their context is, those that wait for you and those newly done on top with their last words; next to them the card of a permission request and the questions waiting in the app; on the right the clock, the failing monitors and the hardware values](docs/display.png)

## What it does

- **Every session at a glance.** In the left column each session on one row, with as few words as it takes: an
  icon for its state, its name on up to two lines, how long (from a minute on), and how full its context is.
  A tap opens its details, which say it all in words: the state, the project, the agent with model and effort,
  how it handles permissions, the tool it used last.

  | Icon | State |
  |---|---|
  | yellow triangle | waits for your approval; the card stands in the middle |
  | violet "i" | waits for your answer |
  | red circle with an exclamation mark | its turn ended at an error, until you tap it |
  | green circle with a check mark | newly done, until you tap it |
  | grey hourglass | at work |
  | grey arrows | its context is being compacted |
  | grey check mark | done |
  | grey clock | done, and something still runs in the background |
  | grey square | stopped |
  | grey circle with a stroke | ended at an error you have looked at |
  | grey clock with an arrow | not known: remembered from before the hub started |
  | grey circle with a square | ended |
  | yellow open lock, at the right | runs everything unchecked (the mode "bypass permissions") |

  The most urgent first, in each group the longest first. Only what needs you is in colour; what runs normally
  is grey. Sessions of the same name have behind it what tells them apart, also on their cards: the folder,
  or since when the hub knows them ("since 14:05"). Sessions that ended, and those done or unknown
  without an event for 30 minutes, wait behind one line at the foot ("8 ended or at rest"), which a tap opens; an
  error only once you have looked at it.
  After a restart of the hub the sessions of the last 12 hours are there again, grey and "unknown", until each
  sends its next event; their open requests are not, as those went back to the app when the hub stopped.
- **How full the context is.** At the right of each session a thin line shows how much of its context window is
  used. From 80 % it needs attention and shows the percentage, from 90 % it is red (the app
  compacts the context at about 97 %); the details always say it. The hub takes the token counts of
  the last answer from the session's transcript, and the window's size from what the agent names
  (see `contextWindows` under [Configuration](#configuration)). While Claude Code compacts a session, its
  icon is two arrows; after that its line is gone until the next answer, since the old value is
  no longer true. The details say when it was compacted last, by hand or by itself. This needs the hooks of
  0.15.0 (`stellwerk hooks install`); Codex' compactions are not shown.
- **Newly done, with its last words.** A session whose turn came to its end is marked "Newly done" until you
  tap it, open it from here or give it its next prompt, also after the display was loaded again. It shows
  the last one or two sentences the agent said, and one that waits for you its question or else its last
  words, so you can tell from the desk what it is about. The hub keeps them in memory only, in no file and
  no log; whoever sees the display can read them.
- **Errors that say what to do.** A turn that ended at an error is not "done": its row turns red and says why, in
  words of the display's own: limit reached, a problem at the provider, check the sign-in, check the billing,
  model not found, answer too long, or just "Error". The title counts it ("1 error"), and it wakes the display,
  without a sound. A tap shows the app's own message; after it the icon is grey until the session goes on. This needs
  the hook of 0.16.0 (`stellwerk hooks install`); Codex reports no errors to its hooks.
- **Permission requests on the display.** Each request becomes a card with the complete input in one box: a
  shell command in full, a file change with path and content, an MCP call with server, tool and parameters.
  Nothing is folded away, and the buttons are always in view below it.
  Characters that hide or reverse text are written out (‹U+202E›), and the card says so.
  **Allow**, **Deny**, or **In the app** to leave it to the Claude app. The oldest request is on top and
  the only one with a filled **Allow**; each card shows how long it has been waiting and how much of the
  hold time is left. An input longer than its box says that it goes on below, and **Allow** waits until
  its end was in view, for a file change as for a command. A card that has only just come or moved takes no
  tap for a moment, so a tap meant for something else allows nothing.
- **The app works as before.** The Claude desktop app shows its own card at the same time, and whichever
  decides first counts. If nobody decides on the display within the hold time (60 s), the request goes
  back to the app. If the hub is not running, Claude Code simply asks in the app, without error messages
  (only the output of `/compact` names it, see [the hooks](#the-hooks)).
- **Claude's questions on the display.** When Claude asks you something with answers to choose from, the
  questions become a card of their own, marked "Question": tap an answer to each, or several where Claude
  allows it, then **Send**. Nothing is picked beforehand, and the card says what an answer means in the
  session's mode. The app asks at the same time, and the first answer counts. An answer in your own words
  is given in the app (see [How a question goes](#how-a-question-goes)).
- **What waits in the app.** When a question goes back to the app, Claude asks in the desktop app's box at
  the end of a turn, needs some input, or has a permission open in the app, the session is listed below the
  cards under "Answer in the app", with the question and how long it has been waiting. A plan waits there as
  well ("Plan"): it is read and approved in the app.
- **Stopped at a blocked action.** In auto mode Claude Code's own check can block an action without asking
  anybody. When the agent then ends its turn, after three more tools at most, the session is not "done": it is
  listed there too, as "Blocked: Bash", until your next prompt. Stellwerk only shows it. What was blocked you
  allow in the app, or do yourself.
- **Codex, if you like.** The sessions and approvals of the Codex app and of Codex' command line appear
  among the others, marked "Codex" and "Codex CLI" (see [Codex](#codex)).
- **T3 Code, if you like.** The Claude and Codex sessions you run in T3 Code appear with their approvals and
  Claude's questions as well, and a tap opens a Claude session there (see [T3 Code](#t3-code)).
- **Cursor, if you like.** Whether Cursor works or is done stands among the others, with its last words. Its requests and
  questions stay in Cursor (see [Cursor](#cursor)).
- **Plan usage.** How much of your Claude and Codex plans' limits is used, and until when a limit lasts that will
  not last until it starts anew, from local sources only (see [Plan usage](#plan-usage)).
- **Open pull requests, if you like.** With a read-only GitHub token, the open pull requests of one
  owner (all repositories) are listed too, each with the state of its Actions runs, drafts and conflicts
  named; Dependabot's stand behind one line. While a card is there, they give way to it behind a line at the
  foot, which a tap opens.
- **A newer release.** With the same token, the status column says when a newer release of Stellwerk is
  out, with the command that sets it up (see [Updating](#updating)).
- **Hardware, if you like.** Load and temperature of processor and graphics card and the memory in use,
  from LibreHardwareMonitor, which Stellwerk sets up for you.
- **Monitors, if you like.** The monitors of your Uptime Kuma in the status column: what is down stands
  out, what works is only a number (see [Uptime Kuma](#uptime-kuma)).
- **Calendar and tasks, a swipe away, if you like.** A second page left of the status column: today's
  and the next six days' events of your calendars with the one running now and the next one, the open
  tasks of your task lists and the GitHub issues assigned to you. Swipe sideways or press the arrow keys
  to get there and back; a new request takes the display back to the first page at once (see
  [Calendar and tasks](#calendar-and-tasks)).
- **A session's details.** A tap on a session opens its folder, model, context in tokens, subagents, the
  step it is at and the first eight characters of its session id below it; the next tap closes them. The step
  ("2 of 4 · Skip a broken file and note it") comes from the list that agents in the Claude desktop app keep; where
  there is none, the tool used last stands in its place.
- **A reminder.** A request that waits longer than 20 seconds pulses, and with sound on the tones come
  once more (`remindAfterSeconds`).
- **A night, if you like.** Between `nightFrom` and `nightTo` (e.g. 23:00 to 07:00) the display goes
  darker than by day after a minute with nothing new, still readable in a dark room; what wakes it by day
  wakes it at night too. With sound on, its tones are quieter then, or none (`nightSound`).
- **The last decisions.** At the foot of the waiting column one line folds the decisions on permission
  requests of the last 24 hours (at most ten): what, when, whose session, and how each ended. A tap opens
  them over the requests, which keep their place; the next tap closes them, and so do a minute without a
  touch and a new request. A restart of the hub keeps them (they come from the audit log).
- **What it runs with, and how its turn ended.** A session's details name its model ("Opus 5.6"), its effort
  and its mode. In most modes but the asking one requests pass Stellwerk by, some or all of them (accept edits,
  auto, never ask, and Codex' own review), so from such a session no card may ever come; the mode that skips
  every check has a yellow open lock in the row as well. A finished turn says when
  something still runs in the background, and when it was stopped; the details say by whom. Sessions of
  Claude Code need the hooks of 0.12.0 for the stop (`stellwerk hooks install`).
- **Open it where it is.** In a session's details a button opens it in its app: a session of the Claude
  desktop app in the app, a chat of the Codex app in Codex, a Claude session of T3 Code in T3 Code. A session waiting for an answer opens there
  with a tap, a pull request, an issue and a failing monitor's page in Uptime Kuma in your default browser. The display says at once where it opens ("Opening
  in Codex …"), as an app may take a few seconds to show it. The hub opens only these kinds of links,
  in seven fixed forms it builds itself (see [Safety](#safety)). Claude Code in a terminal and Codex' command line have no app to open, and Cursor has no link to a session.
  The desktop app's sessions need the hooks of 0.7.0 or later (`stellwerk hooks install`), which send the
  app's own id of the session along.
- **At rest when nothing is new.** After 10 minutes with nothing new and no open request the display
  dims, the clock still readable; anything new or a tap wakes it (`quietAfterMinutes`, see
  [Configuration](#configuration)).
- **Local only.** The hub listens on `127.0.0.1` and nowhere else and needs a token for every hook
  request. The display loads nothing from the internet. The hub opens connections to other machines only
  to `api.github.com`, to your Uptime Kuma and to the links of the calendars you set up, each only once
  you set it up.
- English and German, following the system language (`?lang=en` or `?lang=de` in the address picks
  one). One factor scales every size.

## Requirements

- Windows 10 or 11. On macOS and Linux Stellwerk is set up by hand so far, see [macOS and Linux](#macos-and-linux)
- Node.js 24 (LTS)
- Claude Code: the Claude desktop app or the command line
- Optional: the Codex app or its command line, Cursor
- Microsoft Edge or Chrome for the display (any Chromium browser works)

## Installation

From a [release](https://github.com/Azentrius/stellwerk/releases): download `stellwerk-VERSION.zip` and
`SHA256SUMS`, then in PowerShell (replace the version):

```powershell
(Get-FileHash stellwerk-0.22.0.zip).Hash    # must match the line in SHA256SUMS
gh attestation verify stellwerk-0.22.0.zip --repo Azentrius/stellwerk    # optional, needs gh
Expand-Archive stellwerk-0.22.0.zip -DestinationPath .
cd stellwerk-0.22.0
npm ci --omit=dev
npm link        # optional: makes the command `stellwerk` available everywhere
```

Or from the source:

```powershell
git clone https://github.com/Azentrius/stellwerk.git
cd stellwerk
npm ci
npm run build
npm link        # optional
```

Without `npm link`, use `node dist/cli.js` wherever this README says `stellwerk`.

Then set it up in one go:

```powershell
stellwerk setup
```

It connects Claude Code, and Codex and Cursor when they are used here, adds the start with Windows (see
[Start with Windows](#start-with-windows)), starts Stellwerk and says how it stands. Each step shows
what it changes and asks first; `--yes` answers yes to all of them, `--screen <number>` picks the
display's screen. In a terminal opened as administrator it also adds the firewall rule and sets up
LibreHardwareMonitor (see [Hardware values](#hardware-values)); in any other it names the two commands
for that. The Claude desktop app takes the hooks over in sessions that already run; restart terminals that run
Claude Code.

Or step by step, without the start with Windows:

1. Start the hub: `stellwerk serve`.
2. Connect Claude Code: `stellwerk hooks install`. It shows what it adds to
   `%USERPROFILE%\.claude\settings.json`, asks before writing and keeps a backup of the previous file.
3. Restart terminals that run Claude Code. The Claude desktop app takes the hooks over in sessions that
   already run.
4. Once, in a terminal opened as administrator: `stellwerk install`. It adds a Windows Firewall rule
   that blocks the port for other machines, a second layer next to the fixed address.
5. Open the display with its start file and move the window to the second screen (F11 for full screen):

   ```powershell
   msedge "--app=$(([uri]"$env:LOCALAPPDATA\stellwerk\display.html").AbsoluteUri)"
   ```

   The hub writes `%LOCALAPPDATA%\stellwerk\display.html` when it starts (its console names it); only your
   Windows account can read it. It signs the display in at the hub, which answers with the display and the
   token it connects with. Opened at `http://127.0.0.1:4780` alone, the display says it is not signed in.

## Updating

Download the new release's `stellwerk-VERSION.zip` and `SHA256SUMS` into one folder, then:

```powershell
stellwerk update stellwerk-0.22.0.zip
```

It checks the zip against `SHA256SUMS`, unpacks it into a folder of its own
(`%LOCALAPPDATA%\stellwerk\releases\stellwerk-VERSION`), runs `npm ci --omit=dev` there and points the
two logon tasks at it. Then it renews the forwarders of Codex' and Cursor's hooks, if they run Stellwerk's, starts the
hub again from the new version, and removes the previous releases; `--keep-previous` keeps them. It lists
all of this before it asks. On its screen the display loads the new page by itself. Stellwerk downloads
nothing itself. Settings, token and keys stay where they are, and so do Codex' hooks: since 0.13.1 they
need no new permission in Codex after an update. Only when a version changes the hooks themselves, the
update says so at its end.

The display stays on the screen its task uses now; give `--screen <number>` (as `autostart install`
lists them) to move it, or when that screen is gone or its task names no full placement (position and
size): then the update stops before it changes anything. A display moved to another screen, or one whose
place could not be told, is closed and started again on the screen given once the hub runs: only the
Edge with the display's own profile, found by its folder whatever letters its path holds; other Edge
windows stay open. It stops as well when Task Scheduler
cannot read the display task; only a task it reports as missing makes the update a first setup. And it
stops when Codex' `hooks.json` is there but cannot be read or is no JSON object, as it might still run
a previous release's forwarder; if the file cannot be read only at the end, the previous releases stay.
Cursor's `hooks.json` stops it in the same way, but only when Cursor is connected.

If you made the command `stellwerk` available with `npm link`, it still runs the version it was linked
from. Run `npm link` in the new release's folder, so it runs the new one:

```powershell
cd "$env:LOCALAPPDATA\stellwerk\releases\stellwerk-0.22.0"
npm link
```

When a version adds hooks for Claude Code, `stellwerk status` says so after the update; run
`stellwerk hooks install` then (last: 0.17.0, for the hooks' own token), after the update and the
`npm link` above: a hub from before 0.17.0 does not take the new hooks.

Do the `npm link` after each update: the next one removes this folder, and a link to it would stop working.

With a GitHub token set up (see below), the status column says when a newer release is out: the hub asks
`api.github.com` at its start and every six hours for the newest release of `Azentrius/stellwerk`.

## macOS and Linux

Since 0.18.0 the hub, the display and the hooks work on macOS and Linux too, set up by hand. Tested so far on the
machines of the `test` workflow (macOS 26, Ubuntu 24.04), not yet in everyday use: tell us what you find.

Download `stellwerk-VERSION.zip` and `SHA256SUMS` of a [release](https://github.com/Azentrius/stellwerk/releases),
then in a terminal:

```sh
shasum -a 256 -c SHA256SUMS
unzip stellwerk-0.22.0.zip
cd stellwerk-0.22.0
npm ci --omit=dev
npm link                    # makes the command `stellwerk` available; may need sudo
stellwerk hooks install     # Claude Code
stellwerk codex install     # Codex, if you use it; then allow the hooks there, once
stellwerk cursor install    # Cursor, if you use it
stellwerk serve             # in a terminal that stays open
```

`serve` names the display's start file. Open it in Chrome or Edge, move the window to the second screen and make it
full screen. `stellwerk status` says how it stands and what is left to do.

- **Your folders.** Where this README says `%APPDATA%\stellwerk` and `%LOCALAPPDATA%\stellwerk`, it is here:

  | System | Configuration | Everything else |
  |---|---|---|
  | macOS | `~/Library/Application Support/stellwerk` | the same folder |
  | Linux | `~/.config/stellwerk` (or in `$XDG_CONFIG_HOME`) | `~/.local/state/stellwerk` (or in `$XDG_STATE_HOME`) |

  Only you can open them: folders have mode 700, files 600. The hub closes what was open before and says so, and
  it does not start when it cannot. Claude Code, Codex and Cursor keep their own files in `~/.claude`, `~/.codex` and `~/.cursor`.
- **On Linux take a browser from a package, not a snap.** A browser installed as a snap (Ubuntu's Chromium, for
  example) must not read hidden folders, and the start file lies in one.
- **Claude Code's sandbox.** When it is on (`sandbox.enabled`), add `127.0.0.1` to `sandbox.network.allowedDomains`
  in Claude Code's settings, as its documentation asks for HTTP hooks. `stellwerk status` says so when it is missing.
- **Codex' and Cursor's hooks name node with its full path,** because apps started from the Dock or a menu often do not find it
  otherwise. When you remove that node (say, an old version of nvm), `stellwerk status` says so; run
  `stellwerk codex install` then and allow the hooks in Codex again, and `stellwerk cursor install`.
- **No firewall rule.** The hub listens on `127.0.0.1` only, which other computers cannot reach; here that is the
  only layer.
- **To update,** unpack the new release, run `npm ci --omit=dev` and `npm link` in its folder, end the hub with
  Ctrl+C and start it again.
- **To remove it,** end the hub, then run `stellwerk hooks uninstall`, `stellwerk codex uninstall`,
  `stellwerk cursor uninstall` and `npm rm -g stellwerk`, and delete the folders above.

Only on Windows so far: `setup`, `teardown`, `start`, `stop`, `restart`, `update`, the start at logon (`autostart`)
and the hardware values. Each of these commands says the way by hand.
The [roadmap](ROADMAP.md#stage-7--macos-and-linux) has what comes next.

## Start with Windows

```powershell
stellwerk autostart install
```

It lists your screens, shows the two tasks it adds to the Task Scheduler for your user and asks before
adding them. Both start at logon, without administrator rights:

- **Stellwerk hub** starts the hub without a window. Its messages go to
  `%LOCALAPPDATA%\stellwerk\hub.log` (moved to `hub.log.1` when it grows beyond 1 MB).
- **Stellwerk display** opens the display 20 s later with its start file in Edge's kiosk mode: full screen
  on the 1920×720 screen, without title bar and over the taskbar, with an Edge profile of its own.
  `--screen <number>` picks another screen. Alt+F4 closes the display.

The tasks start what is built in this folder. Run the command again after moving the folder, installing
Node.js elsewhere or rearranging the screens; `stellwerk update` points them at the new release itself.

See how Stellwerk stands, and start, stop or restart it, with

```powershell
stellwerk status
stellwerk start
stellwerk stop
stellwerk restart
```

`stellwerk status` shows what runs and what is set up, and changes nothing: whether the hub answers and
which release it and its task run, the display, LibreHardwareMonitor, and whether the hooks of Claude
Code, Codex and Cursor point at the running release. What needs doing is marked `!!`, with the command for it.

The other three run or end the tasks in order, without administrator rights: the hub first, then the display;
stopping the other way round. The hub runs LibreHardwareMonitor while it runs, when it is set up (see
below), and `stop` ends it too. In the Task Scheduler the tasks can be run and ended by hand as well; the
hub ends together with its task. `stellwerk autostart uninstall` removes the hub's and the display's task.

## Open pull requests

Optional. On github.com create a fine-grained personal access token (Settings › Developer settings ›
Fine-grained tokens):

- Resource owner: the user or organisation whose pull requests you want to see
- Repository access: All repositories
- Permissions: **Pull requests: Read** and **Actions: Read**, nothing else; **Issues: Read** as well
  for the issues assigned to you on the calendar page (see [Calendar and tasks](#calendar-and-tasks))

Then:

```powershell
stellwerk github token --owner Azentrius
```

It asks for the token without showing it, tries it once against `api.github.com` and keeps it, readable
by your Windows user only, in `%LOCALAPPDATA%\stellwerk\github-token`; the owner goes into
`config.json`. Only fine-grained tokens (`github_pat_…`) are accepted. Restart the hub afterwards.

Every two minutes the hub then asks `api.github.com` for the owner's repositories (archived ones are
left out), their open pull requests, the Actions runs on each pull request's head commit, and each pull
request on its own, which alone says whether it can be merged. For a
personal account it adds the private repositories of that owner the token may see, which GitHub's list
of a user's repositories leaves out. Lists longer than one page are read to the end, following GitHub's
links only on `api.github.com`; more than 1000 entries in one list are reported as a problem instead of
showing an incomplete list. Each pull request has two lines: its title, and below it its repository and
number and its checks in words. The icon in front stands for the checks as well:

| Icon | Checks |
|---|---|
| green check mark: passed | all runs passed |
| red exclamation mark: failed | a run failed, timed out or was cancelled |
| grey hourglass: running | runs still going, or waiting for approval |
| none | no runs |

An attention triangle in its place says that GitHub cannot merge a pull request for conflicts with its base
(while GitHub is still working that out, what was known stays); "Conflict" and "Draft" stand in words in the
second line, and a draft's title is quieter. What failed comes first, then what can be merged, what still
runs, and the drafts. Dependabot's pull requests of all repositories stand behind one line, such as "9
dependency updates", with how many projects they are for, the worst checks among them and the time of the
newest; a tap opens the line and shows them below it, each opening in the browser with a tap, and it closes
again a minute after the last touch. A single one keeps a line of its own.

While a permission request or a question is there, the pull requests stand behind one line at the foot of the
column, so the card has the room; a tap opens them over the cards, which keep their place.

GitHub's own inbox shows fewer: only the pull requests that involve you, so Dependabot's are not there.

Below the pull requests the display says why the list could not be brought up to date (token rejected, no
access, not reachable) and how to fix it, or that the last answer is older than 15 minutes. While all is well
it says nothing.
The hub's log (`hub.log`, when it started with Windows) names the question that failed, such as
`GET /repos/<owner>/<repo>/pulls/38 answered 502.`, with GitHub's status, or why it got no answer (timed
out, or the connection's error code), and whether GitHub's rate limit is used up or when to ask again.
The token is never logged and never sent to the display. With the same token the hub asks, at its start
and every six hours, for the newest release of Stellwerk itself, so the status column can say when there
is a newer one (see [Updating](#updating)). `stellwerk github remove` deletes it; the hub then opens no
connection to GitHub.

## Hardware values

Optional. Stellwerk reads the sensors through
[LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) (MPL-2.0) and sets
it up itself, in a terminal opened as administrator with your own account:

```powershell
stellwerk hardware install
```

It shows what it does and asks first:

1. Downloads exactly `LibreHardwareMonitor.zip` of version 0.9.6 from LibreHardwareMonitor's release on
   GitHub and checks its size and SHA-256 against the values in the code. Any other file is refused.
2. Unpacks it to `C:\Program Files\Stellwerk\LibreHardwareMonitor`. Only administrators can change files
   there, which matters because the program runs with administrator rights.
3. Turns on its web server on port 8085 with the user `stellwerk` and a new random password, and starts
   it minimized to the tray (closing its window keeps it running).
4. Adds the firewall rule `Stellwerk-block-inbound-8085`: version 0.9.6 listens on every network
   interface and cannot be limited to `127.0.0.1`.
5. Registers the task **Stellwerk hardware**, which starts it with your administrator rights (reading the
   sensors needs them), and starts it. The task has no start at logon of its own: the hub runs it when it
   starts, runs it again when LibreHardwareMonitor has not answered for a minute (at most every two
   minutes), and ends it when it stops. The hub needs no administrator rights for that.

Restart the hub afterwards. Every 5 s it asks `http://127.0.0.1:8085/data.json`, with the password it
reads from LibreHardwareMonitor's settings, and shows at the foot of the status column:

| Row | Values |
|---|---|
| CPU | total load, package temperature (AMD: Tctl/Tdie) |
| GPU | load and temperature of the graphics card; a separate card before the one built in |
| RAM | memory in use, in percent and GB |

From 90 °C on a temperature is marked with the warning triangle. If the values cannot be read, the status
column says why and how to fix it. Processor temperatures need the [PawnIO](https://pawnio.eu/) driver,
which you install yourself; without it the row shows the load only.

The password matters: LibreHardwareMonitor's web server can also set fan speeds and answers any web
page in a browser on this machine. With the password, a page can neither read the values nor change
anything. Do not open `http://127.0.0.1:8085` in a browser and let it remember the password.

A newer LibreHardwareMonitor comes with a newer Stellwerk, which pins its version and hash; the status
column and `stellwerk status` say when it is due. Run `stellwerk hardware install` again after updating; so too once after updating to 0.8.0, which takes the
start at logon out of the task. `stellwerk hardware uninstall` stops it and removes
the task, the firewall rule and the folder.

## Uptime Kuma

Optional. The status column shows the monitors of your [Uptime Kuma](https://github.com/louislam/uptime-kuma)
(version 2): what fails stands out, what works is only a number.

In Uptime Kuma create an API key (Settings › API Keys › Add API Key, a name such as "Stellwerk"). Then,
with Uptime Kuma's address:

```powershell
stellwerk kuma key --url http://192.0.2.10:3001
```

It asks for the key without showing it, tries it once against the address's `/metrics` and keeps it,
readable by your Windows user only, in `%LOCALAPPDATA%\stellwerk\uptime-kuma-key`; the address goes into
`config.json`. Restart the hub afterwards.

Every minute the hub then asks Uptime Kuma for `/metrics`, with the key as the password, and keeps of each
monitor only its name and status:

- **Down:** on top, with a red label and how long the hub has seen it down.
- **Retrying:** a monitor Uptime Kuma tries again before it says down ("pending"), quieter below.
- **Everything else** is a number: "35 up" ("34 others up" next to a failing one), "1 in maintenance".
  Paused monitors are not counted, since Uptime Kuma leaves them out of its metrics, and neither are groups,
  which only sum up others.

When more fail than fit, the column scrolls by finger, mouse wheel or keyboard; the clock stays in place.

How long a monitor fails is what the hub saw itself: a monitor that was already failing when the hub
first asked, or that changed while Uptime Kuma did not answer, shows no time until it changes again. The
hub remembers these times in `uptime-kuma.json` (only the ids of failing monitors and since when), so they
survive a restart of the hub if its last answer is no more than 15 minutes old. After a longer break they
are not taken: a monitor may have come back and failed again unseen. Below the
numbers the display says why Uptime Kuma could not be asked (not reachable, key rejected, unexpected answer)
and how to fix it, or that its last answer is older than 5 minutes; while all is well it says nothing.

An API key of Uptime Kuma 2 opens `/metrics` and nothing else: it can neither log in nor change a
monitor. On a plain `http://` address the key and the metrics go over your network unencrypted, so use it
only within your own network, or give an `https://` address. The key is never logged and never sent to
the display. `stellwerk kuma remove` deletes it; the hub then opens no connection to Uptime Kuma.

## Calendar and tasks

Optional. With a calendar or the GitHub issues set up, the display has a second page left of the status
column. Swipe sideways, press the arrow keys, or tap the page's tab to get there and back: a row of tabs
in the status column, below the clock, has an icon for each page and marks the one that shows. On the left the event running now and the next one, then today and the next six days with their
events; on the right the open tasks: the GitHub issues assigned to you first (a tap opens one in the
browser), then each task list, overdue ones first. A new request, or a new answer due in the app, takes
the display back to the first page at once; swiped away while something waits, the first page's tab
carries how much. Going to rest takes it back too, and a swipe that wakes it turns no page.

![The calendar page at 1920×720: the event running now and the next one, then today and the next days on the left, the GitHub issues assigned to you and a task list on the right, the status column as on the first page](docs/calendar.png)

A calendar comes from its link for subscribing (iCalendar), which Outlook ("Publish calendar", the ICS
link), Google (the "secret address in iCal format"), Nextcloud and iCloud give:

```powershell
stellwerk calendar add Work
```

It asks for the link without showing it (a `webcal://` link counts as `https://`), tries it once and
keeps it, readable by your Windows user only, in `%LOCALAPPDATA%\stellwerk\calendars.json`. Anyone with
such a link can read the calendar, so it is kept like a token: never logged, never sent to the display.
A Nextcloud task list, or a calendar that needs a password, comes from its export link, with your user
and an app password you make for Stellwerk in Nextcloud (Settings › Security, "Create new app password"):

```powershell
stellwerk calendar add Tasks --user stefan
```

The export link of a list is its address in Nextcloud with `?export` at its end, such as
`https://cloud.example/remote.php/dav/calendars/stefan/tasks/?export`. `stellwerk calendar list` names
the calendars set up, with their host and never their link; `stellwerk calendar remove <name>` forgets
one. Restart the hub after a change.

Every five minutes (`calendarIntervalSeconds`) the hub asks each link: GET only, https only, without
following redirects, at most 2 MB. Of each event it keeps the title, the times and whether it lasts all
day; of each open task its title, due date and priority. Places, descriptions, people and links in them
stay out. It reads time zones (also the Windows names Outlook writes), repetitions from daily to yearly
with their days, counts and ends, and their exceptions and moved occurrences. A time zone or a
repetition it does not know it names once in `hub.log`, and takes the event in this computer's zone,
or once at its start. When a calendar cannot be asked, its events of before stay, and the foot of its
column says why.

For the open GitHub issues assigned to you, set `"githubIssues": true` in `config.json` and give the
GitHub token **Issues: Read** as well (see [Open pull requests](#open-pull-requests)). The hub then also
asks `api.github.com` for the open issues assigned to the token's user, of the owner's repositories only.

## Codex

Optional. Stellwerk shows the sessions of the Codex app and of Codex' command line too, marked "Codex"
and "Codex CLI", and lets you answer their approvals on the display:

```powershell
stellwerk codex install
```

It shows what it adds to `%USERPROFILE%\.codex\hooks.json` and asks first: for each Codex event a
command hook that runs Stellwerk's forwarder (`node %LOCALAPPDATA%\stellwerk\codex\hook.mjs`, with the
folder written out; on macOS and Linux node too has its full path). Then restart the Codex app and allow the new hooks: the hook symbol in its input
field opens "Review hooks"; in Codex' command line it is `/hooks`. Codex runs hooks only after that, and
says nothing about those it leaves out. If no Codex session shows up on the display, look there first:
`stellwerk status` cannot see what was allowed in Codex.

You allow the hooks once. The forwarder lies in the same place in every version, and an update replaces
only that file. So Codex does not ask again when the forwarder changes: what an update puts there is
covered by the check of the release against `SHA256SUMS`.

How Codex differs:

- Codex' hooks are commands. The forwarder passes each event to the hub on `127.0.0.1` with the hook
  token from the token file and prints the hub's answer. Without a hub it ends at once, and Codex asks
  as usual.
- The Codex app shows its own approval card only after the hook has answered. So a Codex request waits
  on the display for 30 s (`codexHoldSeconds`, 10 to 35) and then goes to the app; **In the app** hands
  it over at once.
- With "Approve for me" Codex' own reviewer decides. Stellwerk then holds nothing and shows no card; it
  reads that setting from the session's transcript.
- Questions Codex asks you are listed under "Answer in the app". The app's short helper sessions, which
  have no transcript, are not shown.
- Codex' hook events carry no name for the session. The hub takes the name the Codex app shows for the
  chat from Codex' session index, so it stands in bold above the project, as for every other session.
  A new chat gets its name a few seconds after the first prompt, a renamed one its new name.
- The project below is the one the Codex app files the chat under, from the app's state file, not the
  folder; a chat without a project shows none.
- The context meter uses the window Codex records with its token counts.
- With its token counts Codex also records how much of your plan's limits is used (see
  [Plan usage](#plan-usage)).

Codex' command line (`codex` in a terminal) reads the same `%USERPROFILE%\.codex` as the app: the same
hooks, allowed once for both. Its sessions show as "Codex CLI", named by Codex' session index, with the
folder as the project; the hub tells them from the app's by the first line of their transcript. Its own
question for an approval shows in the terminal, and like the app only after the hook has answered, so
the third button of their cards says **In the terminal**. With Codex' default approval settings a
command the sandbox blocks (a download, say) simply fails without asking; started with
`codex -a on-request`, Codex asks, and the request comes to the display.

`stellwerk codex uninstall` removes exactly these hooks and the forwarder. Versions before 0.13.1 kept the
forwarder in their own folder and do not know its place: before you run `stellwerk codex install` of such a
version, run `stellwerk codex uninstall` with this one, or each event comes twice.

## T3 Code

T3 Code runs Claude and Codex in an app of its own, in its desktop app or in the browser. They run the same hooks
there, so their sessions, approvals and questions come to the display without anything to set up. What is needed are
the hooks of 0.21.0 (`stellwerk hooks install`), which name the thread of a Claude session in T3 Code.

- A session's details say "Claude · T3 Code" or "Codex · T3 Code", and the third button of its cards **In T3 Code**.
- T3 Code shows its own card at the same time for Claude, and whichever decides first counts. Claude's questions can be
  answered on the display as those of the desktop app can (see [How a question goes](#how-a-question-goes)).
- With Codex T3 Code asks only after the hook has answered, as the Codex app does.

To open a Claude session in T3 Code with a tap, start T3 Code and run once:

```powershell
stellwerk t3code install
```

It asks T3 Code on `127.0.0.1:3773` for the id of its environment, which T3 Code tells without a sign-in, and keeps it
in `config.json`; then restart the hub. `--open browser` opens the thread in the default browser instead of the desktop
app, `--port` names another port. The hub itself never asks T3 Code anything and has no access to it.
`stellwerk t3code uninstall` forgets it again.

What to know:

- Opening a thread marks it as read in T3 Code. When T3 Code is closed, the tap starts it, and by its default setting it
  then goes on with threads that were interrupted.
- The browser has to be paired with T3 Code once. Until then it shows the pairing page and forgets the thread. A paired
  browser sends T3 Code's cookie to every service on `127.0.0.1`, Stellwerk's too (the hub does not read it); hence the
  desktop app by default.
- `claude` started by hand in a terminal inside T3 Code counts as part of that thread, and a tap opens it. Its questions
  are answered in the terminal.
- A Codex session of T3 Code opens nowhere: its hooks do not say which thread it is.
- The tap leads to the T3 Code that was asked. When you run a second one, its threads are not found there.
- An account of Claude in T3 Code with a home folder of its own does not read your `settings.json`, so its sessions do
  not come to the display. Other agents in T3 Code do not either.

## Cursor

Optional. Stellwerk shows the sessions of Cursor too, whose desktop app is also called Grok Build:

```powershell
stellwerk cursor install
```

It shows what it adds to `%USERPROFILE%\.cursor\hooks.json` and asks first: a command hook for four of Cursor's events
(you send a prompt, an answer, the end of a turn, the end of a session) that runs Stellwerk's forwarder (`node
%LOCALAPPDATA%\stellwerk\cursor\hook.mjs`, with the folder written out). Hooks of others stay as they are. Then restart
Cursor.

The display shows when Cursor works, when it is done and with which last words, and when a turn was stopped or ended at
an error. The session has the name of its folder, since Cursor's hooks carry none of its own.

What to know:

- **There are no cards for Cursor, and the display cannot tell whether it waits for you.** Cursor has hooks that run
  before every command, but none for the moment it asks. So while it asks you something, it stands there as working. A
  session's details say so.
- **After an hour at work without a word** a session is shown as unknown, as Cursor may have been closed: it did not
  report the end of a session when we tried it. The next event brings it back.
- **Cursor waits for its hooks.** Most of that is the shell it starts for each of them: about half a second on the
  Windows computer we tried. So Stellwerk has none at its tools, and a turn costs that time at its start and its end.
- **Little leaves the forwarder.** Cursor hands every hook the e-mail address of your account, and prompts with it. Only
  the event, the session's id, its folder and model, how a turn ended and the end of an answer go to the hub.
- **No context, no step, nothing to open.** The token counts at the end of a turn add up all its requests, which is not
  how full the context is. And Cursor registers no link that leads to a session.
- Tried with Cursor's desktop app 3.37 on Windows. Not tried: its command line (`cursor-agent`), macOS and Linux.
  Sessions of Grok's command line, which reads the same hooks, are left out.

`stellwerk cursor uninstall` removes exactly these hooks and the forwarder.

## Plan usage

Below the hardware the status column shows how much of your plans' limits is used: one row per window
(Claude 5 h, Claude week, Codex week) with the percent used and when the window starts again. Values an hour
old or more say so. From 80 % a row needs attention, from 90 % it is red.

When a limit does not last until its window starts again at the pace so far, a note below its row says until when it
does: "runs out Fri", or a time for a window of hours. It is reckoned from the share used and the share of the window
that has passed, and only once a fifth of the window has passed, a tenth of the limit is used, and the values are not
older than a seventh of the window (a day of a week). Take it as a hint: in the one recorded week that reached its limit
the limit came 4 to 26 hours before the forecast. No note means that it lasts, or that nobody can tell yet.

Stellwerk opens no connection for this and reads no login; the values come from two local sources:

- **Claude.** The desktop app gives its sessions a tool, `get_usage`, that reports the account's limits.
  When a session calls it, the `PostToolUse` hook carries the answer to the hub, which keeps only the
  limits. Sessions do not call it on their own; a line in your own instructions for Claude Code (the
  memory file in your profile) makes them, for example:
  "At the start of each task, call the desktop app's tool `get_usage` (`mcp__ccd_session_mgmt__get_usage`)
  once." Any session's call updates the values, as the limits are the account's. A model's own weekly
  limit (such as "Fable") shows only once it needs attention. Claude Code in a terminal has no such tool.
- **Codex.** Codex records its limits with its token counts in the transcript the hub reads anyway for
  the context meter.

The hub keeps the latest values in `plans.json`, so they are there again after a restart.

## How a permission request goes

1. Claude Code wants to run a tool that needs your permission and sends the request to the hub.
2. The hub holds it and shows a card. The Claude app shows its own card at the same time.
3. Whatever comes first decides:

| Outcome | What happened |
|---|---|
| Allowed | You tapped **Allow**; the tool runs. |
| Denied | You tapped **Deny**; Claude is told "Denied via Stellwerk". |
| Handed to the app | You tapped **In the app**; the app's card stays open. |
| Time is up | Nobody decided within the hold time; the app's card stays open. |
| Decided in the app | You answered in the app: allowed, rejected or cancelled with Esc. The card goes at once. |
| Cancelled | The session ended while the request was open. |

Every request and its outcome goes into the audit log. For a request decided in the app, the hub only
knows that it was answered there, not how; the tool's run (or its absence) shows in the session.

Once a file edit was allowed in the app, Claude Code may switch the session to accepting edits. Later
edits then need no permission at all, so no card appears for them.

## How a question goes

A question of Claude's (`AskUserQuestion`) stands on the display for up to ten minutes
(`questionHoldSeconds`), and in the app at the same time.

| Outcome | What happened |
|---|---|
| Sent | You tapped **Send**; the answers are on their way to Claude Code. |
| Answered | Claude Code went on with exactly these answers. |
| Not confirmed | Nothing was heard for 5 s: look in the app whether it still asks. |
| Decided in the app | You answered in the app, or were faster there. |
| Handed to the app, time is up | The question waits in the app, listed under "Answer in the app"; also when Claude Code closed the connection before. |

The display sends only which of the options you tapped; the hub puts in the words of the question it holds.
**An answer is not a permission:** where the session asks first, Claude still asks before it runs a tool that
needs your permission. In auto mode, Claude Code's own check may take your answer as consent, and in the other
modes that pass Stellwerk by, Claude can act on it at once. The card says which of these applies, by the mode
the hub saw last; a change in the app shows with the session's next event.

Permissions stand above questions, since they wait for a shorter time.

Some questions stay in the app: those with something the card would not show (a preview, answers filled in
beforehand, an unknown field), with texts that repeat or are very long, those of subagents, all of sessions
outside the desktop app and T3 Code, the same one asked twice at once, and more than three at once of a session or ten in all.

## The hooks

`stellwerk hooks install` adds these HTTP hooks, all to `http://127.0.0.1:4780/hooks/claude-code` (the one
for questions to `…/hooks/claude-code/question`) with the hooks' own token in the header `Authorization`:

| Event | Used for | Timeout |
|---|---|---|
| `UserPromptSubmit` | working | 3 s |
| `PermissionRequest` | the card; the hub holds the request (a question goes straight back) | 90 s |
| `PermissionRequest`, only `AskUserQuestion` | the card for Claude's questions | 620 s |
| `Notification` | waiting for you (`agent_needs_input`, `elicitation_dialog`, `permission_prompt`, and `quota_auto_resume_stale`: a limit was reset while the computer slept), working again after a limit (`quota_auto_resume_fired`), done (`idle_prompt`); other types are named once in `hub.log` | 3 s |
| `Elicitation` | an MCP server asks something during its tool call: answered at once and empty, so the app shows its own dialog; named once per server in `hub.log` | 3 s |
| `PostToolUse`, `PostToolUseFailure` | working; a card allowed in the app goes at once; the step of the app's list, the plan's limits | 3 s |
| `Stop` | done, what still runs in the background, and the agent's last words | 3 s |
| `StopFailure` | the turn ended at an error, and why; no `Stop` follows | 3 s |
| `Interrupt` | stopped, and by whom; no `Stop` follows (Claude Code 2.1.335 or later) | 3 s |
| `PermissionDenied` | which tool auto mode turned down by itself: for the session's details, and to say when a turn stopped at it; answered at once and empty, never with leave to try again | 3 s |
| `PreCompact`, `PostCompact` | the context is being compacted, and was; both answered at once and empty | 3 s |
| `SubagentStart`, `SubagentStop` | counting subagents (pairs by `agent_id`) | 3 s |
| `SessionEnd` | ended, hidden after 10 minutes | 1 s |

Questions have a hook of their own, so that they can wait longer than a permission; without it they are
answered in the app, as before 0.13.0. The short timeouts keep a hung hub from slowing Claude Code down. None of the hooks blocks Claude Code
when the hub is not running. An answer to `PreCompact` could stop the compaction or tell it what to keep; the
hub's is always empty. The output of `/compact` in the app names every hook that ran for it, so Stellwerk's two
stand there as well: as completed, or as failed when the hub is not running. The session is compacted either
way. There is no `SessionStart` hook, because that event takes no HTTP hooks: a
session appears with its first event, which in the desktop app is the first prompt.
`stellwerk hooks uninstall` removes exactly these entries. Before you go back to a version older than 0.13.0, run it
with this one: older versions do not know the hook for questions. After going back to one older than 0.17.0, run its
`stellwerk hooks install`: such a hub does not know the hooks' own token.

Each hook also sends three values from Claude Code's environment, which say where the session runs: the desktop app's own
id of it (`CLAUDE_CODE_HOST_SESSION_ID`), T3 Code's id of its thread (`T3CODE_THREAD_ID`) and what started Claude Code
(`CLAUDE_CODE_ENTRYPOINT`). They are no proof of anything. The hub takes only the exact form of each id, builds the link
for a tap from it, and holds a question only for a session the desktop app or T3 Code itself started, since there the
question shows at the same time. None of the three reaches the display.

**The hooks' own token.** It stands in `settings.json` as it is, and is good only for reporting events. The hub
derives it from the secret in its token file, and neither that secret nor the key of the display can be worked out from
it. Whoever gets it, say from settings you keep in a repository, can make the display show made-up sessions and
requests, or end a card, after which the app asks as always; allowing something takes the display. Up to 0.16.0 the
hooks carried the secret itself, in the user environment variable `STELLWERK_TOKEN`, which every program you started
got; `stellwerk hooks install` removes it. The hub still takes such hooks until then.

To renew both, stop Stellwerk, delete the token file, start it and set the hooks up again (`stellwerk stop`,
`Remove-Item "$env:LOCALAPPDATA\stellwerk\token"`, `stellwerk start`, `stellwerk hooks install`). On macOS and Linux
end the hub with Ctrl+C, delete `token` in [its folder](#macos-and-linux), and use `stellwerk serve` to start it.

## Configuration

`%APPDATA%\stellwerk\config.json`, all optional:

```json
{
  "port": 4780, "holdSeconds": 60, "sound": false, "quietAfterMinutes": 10, "remindAfterSeconds": 20,
  "nightFrom": "23:00", "nightTo": "07:00", "nightSound": "quiet", "scale": 1, "debugRawLog": false
}
```

| Setting | Meaning |
|---|---|
| `port` | Port on 127.0.0.1. After a change run `stellwerk hooks install` again. The address cannot be changed. |
| `holdSeconds` | How long a request waits on the display before it goes back to the app: 10 to 80 (at least 10 s below the hook timeout of 90 s). |
| `questionHoldSeconds` | How long a question of Claude's can be answered on the display before only the app has it: 10 to 600, ten minutes by default. |
| `sound` | A soft chime for each new request or question. |
| `nightFrom`, `nightTo` | The night by the display's clock, as "HH:MM" (e.g. "23:00" and "07:00", also over midnight); both or neither, none by default. At night the display rests after a minute with nothing new, also when `quietAfterMinutes` is 0, and goes darker than by day, still readable; what wakes it by day wakes it then too. |
| `nightSound` | The tones at night, with `sound` on: `"quiet"` (by default) at a quarter of their loudness, `"off"` none, `"on"` as by day. The display shows a new request at night all the same. |
| `remindAfterSeconds` | An open request reminds after this many seconds: its card pulses (a frame without motion), and with `sound` the tones come once more: 0 (never) to 300, 20 by default. |
| `quietAfterMinutes` | The display rests, dimmed with the clock still readable, after this many minutes with nothing new and no open request: 0 (never) to 1440, 10 by default. A new request, a new answer due in the app, a monitor going down, a new pull request, failed checks or a conflict wake it, and so does a tap, which presses nothing else. |
| `scale` | Scales every size of the display (0.5 to 3). At 1, no text is smaller than 20 px and no button lower than 64 px. |
| `debugRawLog` | Writes every hook request as received to `debug-raw.jsonl`, like `stellwerk serve --debug-raw`. It holds prompts and code; `stellwerk raw-log delete` deletes it. |
| `githubOwner` | Whose open pull requests to list; set by `stellwerk github token --owner`. Needs the GitHub token. |
| `githubIntervalSeconds` | How often to ask GitHub: 60 to 3600, 120 by default. |
| `githubIssues` | Also list the open issues of `githubOwner`'s repositories assigned to you, on the calendar page: false by default. The token needs "Issues: Read". |
| `calendarIntervalSeconds` | How often to ask the calendars set up with `stellwerk calendar add`: 60 to 3600, 300 by default. |
| `t3Code` | How a tap opens a thread of T3 Code: `environment`, `port` and `open` (`"app"` or `"browser"`); set by `stellwerk t3code install`. |
| `hardwareMonitor` | Show the hardware values; set by `stellwerk hardware install` and `uninstall`. |
| `uptimeKumaUrl` | Uptime Kuma's address, such as `http://192.0.2.10:3001` (no path); set by `stellwerk kuma key --url`. Needs the API key. |
| `uptimeKumaIntervalSeconds` | How often to ask Uptime Kuma: 30 to 3600, 60 by default. |
| `contextWindows` | Context windows by model id for the context meters, e.g. `{ "claude-sonnet-5-5": 400000 }`; what stands here goes before all else. Without it the desktop app's own figure counts, once the session asked the app for its usage, then the model's window from Claude Code's hooks (2.1.345 or later), then 1M for Opus 5.5 and 200k for others, or 1M once more than 200k are in use. Codex records its window itself. |
| `codexHoldSeconds` | How long a Codex request waits on the display before the Codex app shows its own card: 10 to 35, 30 by default. |

Restart the hub after a change.

## Files

The places on Windows; [macOS and Linux](#macos-and-linux) have the same files in folders of their own.

| Path | What |
|---|---|
| `%APPDATA%\stellwerk\config.json` | Configuration |
| `%LOCALAPPDATA%\stellwerk\token` | The hub's secret, from which the hooks' token and the display's key are derived; only your Windows user can read it |
| `%LOCALAPPDATA%\stellwerk\display.html` | The display's start file with the key that signs it in, written by the hub; only your Windows user can read it |
| `%LOCALAPPDATA%\stellwerk\audit.jsonl` | Audit log: every permission request and every question held for the display, with the answers sent from there, with time, session (and its title), whose agent, project, tool, input and outcome; the hub reads its end at a start for the last decisions |
| `%LOCALAPPDATA%\stellwerk\debug-raw.jsonl` | Raw hook data, only in debug mode |
| `%LOCALAPPDATA%\stellwerk\hub.log` | Messages of the hub started at logon |
| `%LOCALAPPDATA%\stellwerk\edge-display\` | Edge profile of the display started at logon |
| `%LOCALAPPDATA%\stellwerk\github-token` | The read-only GitHub token, if set up; only your Windows user can read it |
| `%LOCALAPPDATA%\stellwerk\uptime-kuma-key` | The API key of Uptime Kuma, if set up; only your Windows user can read it |
| `%LOCALAPPDATA%\stellwerk\calendars.json` | The calendars' names and links, with the user and app password of a Nextcloud list, if set up; only your Windows user can read it |
| `%LOCALAPPDATA%\stellwerk\plans.json` | The latest usage of your plans' limits, for the display after a restart |
| `%LOCALAPPDATA%\stellwerk\sessions.json` | The sessions on the display (id, folder, title, project, context, first and last activity), for the display after a restart |
| `%LOCALAPPDATA%\stellwerk\uptime-kuma.json` | Since when monitors of Uptime Kuma fail (ids and times only), for the display after a restart |
| `%LOCALAPPDATA%\stellwerk\hardware.json` | The version of LibreHardwareMonitor `hardware install` set up, to say when a newer one is due |
| `%LOCALAPPDATA%\stellwerk\codex\hook.mjs` | The forwarder Codex' hooks run, if set up; the same place in every version |
| `%LOCALAPPDATA%\stellwerk\cursor\hook.mjs` | The forwarder Cursor's hooks run, if set up; the same place in every version |
| `%LOCALAPPDATA%\stellwerk\releases\` | The releases set up by `stellwerk update`, one folder `stellwerk-X.Y.Z` each |
| Tasks `Stellwerk hub`, `Stellwerk display` | Start with Windows, in the Task Scheduler |
| `%USERPROFILE%\.claude\settings.json` | Claude Code's settings with the hooks and their own token; backups next to it as `settings.json.stellwerk-….bak` |
| Firewall rule `Stellwerk-block-inbound-4780` | Blocks the port for other machines |
| `C:\Program Files\Stellwerk\LibreHardwareMonitor\` | LibreHardwareMonitor with its settings, if set up |
| Task `Stellwerk hardware`, firewall rule `Stellwerk-block-inbound-8085` | Its start (run and ended by the hub), and its port closed to other machines |
| `%USERPROFILE%\.codex\hooks.json` | Codex' hooks with Stellwerk's forwarder, if set up; backups next to it as `hooks.json.stellwerk-….bak` |
| `%USERPROFILE%\.cursor\hooks.json` | Cursor's hooks with Stellwerk's forwarder, if set up; backups next to it in the same way |

## Safety

- The hub listens on `127.0.0.1` only; the address is fixed in the code. On Windows a firewall rule is a second
  layer; on macOS and Linux there is none.
- Hook requests need the hooks' own token, which is good for nothing else (see [The hooks](#the-hooks)), and
  `Content-Type: application/json` (otherwise 401 and 415). The content
  type makes a browser ask first (CORS preflight), which the hub never answers, so no web page can post
  events.
- The display signs in before it gets anything: its start file, which only your Windows account can
  read, posts a key derived from the hub's secret to the hub, and only that answer carries the page token
  the WebSocket needs. The display keeps it in its tab's storage for the hub's address and port, which
  no other site or port can read, and sends it only in the WebSocket handshake. There is no cookie:
  browsers send cookies of `127.0.0.1` to every port, so another local service, also one of another
  account, would get it. The address alone gives no token; the key is in no address and no log. A test
  in a real Edge (`tools/check-browser.ts`, also in CI) visits a second local service after the sign-in
  and checks that it gets nothing to decide with.
- Decisions travel only over the display's WebSocket. The hub checks `Host` and `Origin` (against
  DNS rebinding and foreign pages) and the page token. A broken
  or oversized message closes only its own connection.
- Only for questions does the hub send Claude Code a tool's input, and only for `AskUserQuestion`: the
  questions exactly as they came, with the labels of the options tapped. The display names options by number,
  never by text; a number that was not offered is refused, and so is an answer to anything but a question. A
  question whose form the hub does not know completely gets no card.
- Nothing is allowed automatically: no rules, no "always allow". A question of an MCP server
  (`Elicitation`) the hub never answers; the app asks you itself.
- The hub starts no programs, except that on Windows `serve` runs `icacls` (fixed arguments, no shell) when it
  creates the token file or writes the display's start file, so that only your Windows account can read
  them, and that a tap on the display can have it open a link with the system (`explorer.exe`, on macOS
  `/usr/bin/open`, on Linux `/usr/bin/xdg-open`, with the link as its only argument, no shell). The display only names what to open; the hub builds the link
  from what it shows and opens only seven forms: `claude://claude.ai/epitaxy/local_…` (a session of the
  desktop app), `codex://threads/<id>` (a Codex chat), `t3code://threads/<id>/<id>` and
  `http://127.0.0.1:<port>/<id>/<id>` (a thread of T3 Code, in its desktop app or in the browser), `https://github.com/<owner>/<repo>/pull/<n>` (a
  pull request it lists), `https://github.com/<owner>/<repo>/issues/<n>` (an issue it lists) and
  `<uptimeKumaUrl>/dashboard/<id>` (a failing monitor it shows), at most one a second. With LibreHardwareMonitor set up, the hub also runs and ends the task "Stellwerk hardware"
  (`schtasks /Run` and `/End`, fixed arguments, no shell), so that LibreHardwareMonitor runs while the
  hub runs; an administrator registered that task, and it starts only the program in its own folder in
  Program Files.
- It connects to other machines only to `api.github.com`, for the list of pull requests, the issues
  assigned to you and the newest release of Stellwerk, and only with a fine-grained read-only token you
  set up; to Uptime Kuma at the address you set up, only for `/metrics` and only with its API key; and
  to the links of the calendars you set up, GET only, https only, without redirects. Besides that it asks
  LibreHardwareMonitor on `127.0.0.1:8085` for the sensor values, if you set it up, and nothing else of
  it. The display loads only the hub's own files under a strict Content Security Policy and shows hook
  data, pull request and issue titles and the titles of events and tasks as text, never as HTML.
- For the context meters the hub reads session transcripts, only under `%USERPROFILE%\.claude\projects`
  and `%USERPROFILE%\.codex\sessions` (a path elsewhere in a hook event is ignored), only from their end,
  and only the token counts, the model, the context window, the session's title and, for Codex, who
  approves and the usage of the plan's limits. Prompts, code and answers in them are not read into the
  hub's state and never reach the display.
- Of the list of steps an agent keeps in the Claude desktop app (`mcp__ccd_turn__update_plan`) the hub keeps the steps, at
  most 120 characters each, and only in memory: they are in no file and no log, and go with the next list or the end of
  the session. The display gets the one step the session is at.
- Of what tools return, the hub looks only at the desktop app's answer to `get_usage`, and keeps only
  the plan's limits from it (percent, window, reset, the model of a model's own limit) and the size of
  the session's context window.
- Of how a session runs the hub keeps the model, the effort level and the permission mode; of what runs in
  the background only how many tasks, never their commands; of a call that auto mode turned down only the
  tool's name, and in memory only what it was called with, until the next prompt at the latest, to recognise the same
  call when it runs after all; of a compaction when it was and whether by hand, never the summary, which `PostCompact`
  carries and which holds the whole session. Of the agent's last answer in a turn it keeps the last one or two sentences, at most 300
  characters, without markup, and only in memory: they are in no file and no log, go with the session's next
  prompt, and are shown as text. Of an error it keeps why, as one of seven words of its own, and in the same way the
  app's message, never the error's details. After a restart it still knows the model and the context window of a
  session, not the rest.
- For the names of Codex sessions the hub reads Codex' session index
  (`%USERPROFILE%\.codex\session_index.jsonl`) from its end, and only the name of a session it shows.
  For their projects it reads the Codex app's state file (`%USERPROFILE%\.codex\.codex-global-state.json`)
  when it changed, and keeps only the names of projects and which chat belongs to which; the rest of the
  file (the app's drafts and window state) is not kept.
- Codex events come through Stellwerk's forwarder to their own endpoint, with the same checks as the
  others (token, content type, `Host`). The forwarder derives the hook token from the token file, talks
  only to `127.0.0.1` and prints only the hub's answer.
- Cursor's events come through a forwarder of their own to an endpoint that takes only reports: four events, with the
  same checks. Whatever else arrives there is refused, so nothing from Cursor can become a card or be allowed. This
  forwarder prints nothing, and it leaves out what Cursor sends along: e-mail address, prompts, commands, their output.
- `stellwerk update` takes a release only if it matches the `SHA256SUMS` next to it and unpacks it only
  into its own folder in `%LOCALAPPDATA%\stellwerk\releases`; it downloads nothing itself.
- `stellwerk hardware install` downloads one file, pinned by size and SHA-256, and unpacks it only into
  its own folder in Program Files. LibreHardwareMonitor runs with administrator rights; its web server
  needs a password and is closed to other machines by a firewall rule.
- Hook requests are limited to 1 MB; at a time, 20 permission requests and 10 questions are held at most.

Details and how to report a problem: [SECURITY.md](SECURITY.md).

## When nothing shows up

When the hub turned requests away, the status column says so as a warning: how many, when and why the
last one (a missing or wrong token, hook data it could not take, a request from elsewhere, a display
without sign-in). The hub's console (or `hub.log`, when it started with Windows) has the details, at most
once a minute per reason and never with the token:

| Message | What to do |
|---|---|
| `hook request without a token (401)` | Hooks from before 0.17.0, without their variable `STELLWERK_TOKEN`: run `stellwerk hooks install`. |
| `hook request with a wrong token (401)` | The token file was renewed: run `stellwerk hooks install` again. |
| `request with the Host header … (403)` | Open the display at `http://127.0.0.1:4780` or `http://localhost:4780`, not under another name. |
| `display sign-in with a wrong key` | The token changed since the start file was opened: start the hub, then the display again. |
| `display connection without the right page token` | Open the display with its start file (`stellwerk status` says where it is); on Windows `stellwerk restart` opens it too. |

If the console stays silent, Claude Code sends nothing: check that the hooks are in
`%USERPROFILE%\.claude\settings.json` and that the session was started after `stellwerk hooks install`.

If a Codex chat stays away while others show: Codex starts its hooks in the chat's folder, and a chat
keeps its folder when that is renamed or moved. With the folder gone, Codex starts no hook for the chat
and reports no error. Start a new chat in the project, or put a junction with the old name where the
folder was (`New-Item -ItemType Junction -Path <old> -Target <new>`; remove it with `cmd /c rmdir <old>`,
not with `Remove-Item`, which in Windows PowerShell 5.1 can delete what the junction points to).

While the raw hook log is on (`debugRawLog` or `--debug-raw`), the status column says so: the file holds
prompts and code, so turn it off and delete `debug-raw.jsonl` when you are done.

## Known limits

- On macOS and Linux Stellwerk is set up and started by hand, and the hardware values are missing
  (see [macOS and Linux](#macos-and-linux)).
- Plan usage of Claude comes only through the desktop app: its tool `get_usage` is what reports the
  limits. Claude Code in a terminal without the desktop app has no such tool.
- The built-in browser's cards that ask to allow a site fire no permission request, so they do not show
  on the display; answer them in the app.
- Once a file edit was allowed in the app, Claude Code may switch the session to accepting edits; later
  edits then ask for nothing, and no card appears for them.
- For a request decided in the app, the hub only knows that it was answered there, not how.
- A session appears with its first event (in the desktop app, the first prompt): its start takes no HTTP
  hooks.
- The Codex app and Codex' command line show their own approval only after the hook has answered, so a
  Codex request waits on the display for a shorter time (`codexHoldSeconds`, 30 s by default, at most
  35 s) before it goes to Codex.

## Uninstall

On macOS and Linux see [there](#macos-and-linux). On Windows in one go, the counterpart of `stellwerk setup`:

```powershell
stellwerk teardown
```

It stops Stellwerk, then removes the start with Windows and the hooks of Claude Code and Codex; each
step shows what it changes and asks first (`--yes` answers yes to all of them). The GitHub token, the
API key of Uptime Kuma and the calendars go only if you say so, never with `--yes`. In a terminal opened as administrator
it also removes LibreHardwareMonitor and the firewall rule; in any other it names the two commands for
that. Your settings, the token file, the audit log and the releases stay; it names the command that
removes them.

Or step by step:

```powershell
stellwerk autostart uninstall
stellwerk github remove
stellwerk kuma remove
stellwerk calendar remove <name>   # each calendar
stellwerk hooks uninstall
stellwerk codex uninstall
stellwerk hardware uninstall # as administrator: LibreHardwareMonitor, its task and firewall rule
stellwerk uninstall          # as administrator: removes the firewall rule
npm rm -g stellwerk          # if you used npm link
Remove-Item -Recurse "$env:LOCALAPPDATA\stellwerk", "$env:APPDATA\stellwerk"
```

`stellwerk autostart uninstall` removes only the tasks: a hub or display they started keeps running until
you close it or log off. To end the hub first: `schtasks /End /TN "Stellwerk hub"`.

Restart the Claude desktop app afterwards.

## Development

```powershell
npm run typecheck
npm test                       # unit tests and the hub end to end; runs the TypeScript sources directly
npm run build                  # dist/: the hub and the display
npm run demo                   # a hub on port 4781 with made-up sessions, own token and audit log
npm run package                # build/: stellwerk-VERSION.zip and SHA256SUMS, reproducible
node tools/check-browser.ts    # in a real Edge (after the build): the display's sign-in
node tools/check-monitors.ts   # many failing monitors scroll to the last one
node tools/check-columns.ts    # the agents and the waiting column, a card far down
node tools/check-cards.ts      # permission cards: every tool, buttons in view, Allow waits for the end
node tools/check-overview.ts   # at a glance: no colour while nothing needs you, newly done, errors, last words
node tools/check-questions.ts  # questions: all of them readable, picked by finger and keys, what is sent
node tools/check-quiet.ts      # the display at rest: dims, what wakes it
node tools/check-screens.ts    # the pages: swipe, tabs, arrow keys, back to the first for a new request
node dist/cli.js serve --debug-raw --simulate-hang
```

`--simulate-hang` leaves status hooks unanswered, to see how Claude Code behaves with a hung hub. The hub
reads the display's files when it starts: after `npm run build`, restart it. The screenshot above is the
demo at `http://127.0.0.1:4781/?lang=en`, taken with Edge at 1920×720; one of its sessions comes to its end
every minute, to show what is newly done, and another ends at an error. More in
[CONTRIBUTING.md](CONTRIBUTING.md).

What comes next is in [ROADMAP.md](ROADMAP.md).

## Releasing

1. Set the version in `package.json` (with `npm version --no-git-tag-version X.Y.Z`, which updates the
   lockfile too) and give its section in `CHANGELOG.md` the date: `## X.Y.Z – YYYY-MM-DD`.
2. Merge to `main`.
3. On GitHub: Actions › **release** › Run workflow (branch `main`). The workflow runs all tests on
   Windows, checks that the version is new and matches `package.json` and that its changelog section has
   a date, builds `stellwerk-X.Y.Z.zip` with `SHA256SUMS` (reproducible, from the time of the commit),
   signs a build provenance for it and creates the tag `vX.Y.Z` with a release whose notes come from
   `CHANGELOG.md`. Releases cannot be changed afterwards.

## License

Stellwerk is licensed under the [Apache License 2.0](LICENSE); see also [NOTICE](NOTICE). The fonts DM
Sans, DM Serif Display and Red Hat Mono are licensed under the SIL Open Font License 1.1. The icons are
Font Awesome Free 5.15.4 by Fonticons, Inc., taken over through `@patternfly/react-icons` 6.4.0 and
licensed under CC BY 4.0 ([ui/CC-BY-4.0-Font-Awesome.txt](ui/CC-BY-4.0-Font-Awesome.txt)), except the
icon "pending", PatternFly's own icon from the same package, licensed under the MIT License
([ui/MIT-PatternFly-Icons.txt](ui/MIT-PatternFly-Icons.txt)). The Stellwerk sign (`ui/icon.svg`) is a
mark of Azentrius and is not licensed under the Apache License.

Stellwerk is an independent project and is not affiliated with or endorsed by the makers of Claude
Code, the Claude app or Codex. These names are trademarks of their respective owners.

Made by [Azentrius](https://azentrius.com).
