# Security Policy

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

Report them privately through GitHub instead:
[Report a vulnerability](https://github.com/Azentrius/stellwerk/security/advisories/new)
(tab **Security → Report a vulnerability** in this repository).

Please include:

- what is affected (hub, display, hook setup, forwarders of Codex and Cursor, firewall rule,
  `stellwerk update`, `autostart`, hardware monitor setup; version or
  commit),
- steps to reproduce,
- the impact you expect.

We aim to acknowledge reports within 7 days. This is a small project, so a fix
may take longer; we will keep you informed and credit you in the advisory
unless you prefer to stay anonymous.

## Supported versions

| Version | Security fixes |
|---|---|
| Newest release | yes |
| Older releases | no |
| `main` | development state, not a supported installation |

Stellwerk is in its 0.x line: only the newest release is supported. Security
fixes go into a new patch or minor release; older releases get no backports.

To stay on a supported version, update to the newest release (see "Updating"
in the [README](README.md)): download its `stellwerk-X.Y.Z.zip` and
`SHA256SUMS` into one folder, then

```powershell
gh attestation verify stellwerk-X.Y.Z.zip --repo Azentrius/stellwerk    # optional, needs gh
stellwerk update stellwerk-X.Y.Z.zip    # checks the zip against SHA256SUMS first
```

## How fixes are announced

A fixed vulnerability is announced with:

- a GitHub security advisory in this repository (tab **Security**), with a
  CVE ID where one is assigned,
- an entry in `CHANGELOG.md` marked as a security fix,
- the release notes of the fixed release, which come from `CHANGELOG.md`.

To be notified, watch this repository's releases on GitHub (**Watch › Custom
› Releases**). With a GitHub token set up, the display also says when a newer
release is out.

## What Stellwerk does

The hub can allow tool calls of AI agents: a decision on the display lets
Claude Code run a command or change a file. That is why it is built to be
reachable only from the machine it runs on and only by the display it serves:

- it listens on `127.0.0.1` only (fixed in the code); on Windows a firewall
  rule that blocks the port for other machines is a second layer, on macOS and
  Linux the fixed address is the only one;
- hook requests need a bearer token and `Content-Type: application/json`;
  that token only lets a program report events: it is derived from the secret
  in the token file, and neither the secret nor the display's key follows from
  it. It stands in Claude Code's settings, which other programs of yours can
  read, and which some people keep in a repository; whoever has it can report
  made-up sessions and requests or end a card on the display (the app then asks
  as always), but allow nothing. The token file is readable by the current
  user only, and neither is ever logged. Up to 0.16.0 the hooks carried
  the secret itself, in the environment of every program you start; the hub
  still takes that until `stellwerk hooks install` ran once more;
- the display signs in before it gets anything: a start file readable by
  the current user only posts a key derived from the hub's secret, and
  only the hub's answer to it carries the page token the WebSocket needs;
  the display keeps it in storage of the hub's origin (address and port),
  which other sites and ports cannot read, and sends it only in the
  WebSocket handshake; there is no cookie, since cookies of `127.0.0.1` go
  to every port and so to other local services; the address alone gives no
  token; the key is in no address and no log; `tools/check-browser.ts`
  checks this in a real Edge with a second local service;
- decisions travel only over the display's WebSocket, which needs the right
  `Host`, the right `Origin` and the page token from the sign-in; a broken
  or oversized message (over 4 KB) or an unreadable request target closes
  only its own connection;
- only for a question of Claude's (`AskUserQuestion`) does the hub answer with a
  tool's input: the questions exactly as they came, with the labels of the
  options tapped; the display names them by number, never by text, and a
  question whose form is not completely known goes to the app;
- the hooks that only report get an empty answer, also `PreCompact`, whose answer
  could stop a compaction or tell it what to keep; of `PostCompact` the hub drops
  the summary of the session it carries, and of `StopFailure` the error's details;
  the app's message about an error stays in memory and is shown as text;
- every request is checked against `Host` (DNS rebinding);
- nothing is allowed automatically;
- the hub runs and ends one task: "Stellwerk hardware", with `schtasks /Run`
  and `/End` and fixed arguments, no shell, so that LibreHardwareMonitor runs
  while the hub runs; that task was registered by an administrator and starts
  only the program in its own folder in Program Files;
- on macOS and Linux its folders have
  mode 700 and its files 600: the hub sees to it before it reads anything, also
  for what was there before, and does not start when it cannot (another user's
  file, a link in the place of the token, a disk without permissions). Claude
  Code's settings, which carry the hooks' token, are not Stellwerk's: when other
  users can read them, `hooks install` says so and leaves them as they are;
- the hub starts no programs but one: on a tap on the display it hands a link
  to the system (`explorer.exe`, on macOS `/usr/bin/open`, on Linux
  `/usr/bin/xdg-open`, with the link as its only argument and no shell in
  between), which opens it with the program registered for it. The display only
  names a session, a pull request, an issue or a monitor; the hub builds the
  link itself from what it shows and opens only seven forms, checked whole, none
  of which can hold a character that means something to a shell:
  `claude://claude.ai/epitaxy/local_…` (the desktop app's own id of a
  session, which its hooks send in a header), `codex://threads/<UUID>` (a chat
  of the Codex app), `t3code://threads/<UUID>/<UUID>` and
  `http://127.0.0.1:<port>/<UUID>/<UUID>` (a thread of T3 Code, in its desktop
  app or in the browser: the environment set up with `stellwerk t3code
  install` and the thread's id, which the session's hooks send in a header;
  never with a prompt or anything else behind it),
  `https://github.com/<owner>/<repo>/pull/<n>` (a pull
  request of the watched owner that it lists),
  `https://github.com/<owner>/<repo>/issues/<n>` (an issue it lists) and
  `<uptimeKumaUrl>/dashboard/<id>` (a failing monitor it shows, at the address
  set up), at most one a second. Only the
  setup commands run `icacls`, `powershell`, `netsh` and `schtasks`, with
  fixed arguments and without a shell; `serve` restricts the token file and
  the display's start file with `icacls` when it creates or changes them;
- the hub connects to two other machines at most. One is `api.github.com`
  (fixed in the code), for the list of open pull requests and the newest release
  of `Azentrius/stellwerk` (to say that there is one; nothing is downloaded), and only once a GitHub
  token is set up: fine-grained only, meant to read pull requests and Actions
  and nothing else, kept like the hub's secret, never logged, never sent to the
  display; GitHub's answers are checked before use, redirects are not
  followed, and of the "next" links of long lists only those on
  `api.github.com` are followed, at most 10 pages per list;
- the other is Uptime Kuma at the
  address set up with `stellwerk kuma key` (http or https, host and port,
  no path), only for `/metrics`, only once an API key is set up (which in
  Uptime Kuma 2 opens `/metrics` and nothing else), kept like the hook
  token, never logged, never sent to the display; redirects are not
  followed, and of the answer the hub keeps only each monitor's name and
  status; its file `uptime-kuma.json` holds only the ids of failing
  monitors and since when they fail;
- besides that the hub asks only LibreHardwareMonitor on `127.0.0.1:8085`
  for `data.json`, when the hardware monitor is set up, with the password
  from LibreHardwareMonitor's settings file, and never sends that password
  to the display;
- for the context meters the hub reads session transcripts named in hook
  events, only under `%USERPROFILE%\.claude\projects` and
  `%USERPROFILE%\.codex\sessions` (after following links), only from their
  end, and keeps only the token counts, the model, the context window and,
  for Codex, who approves and the usage of the plan's limits, and from the
  first line only who wrote it (`originator`), to tell Codex' command line
  from its app; nothing else of a transcript reaches its state, the display
  or its file `plans.json`;
- of the agent's last answer in a turn (`last_assistant_message` of the `Stop`
  hook) the hub keeps the last one or two sentences, at most 300 characters,
  for the display, and only in memory: never in a file or a log; they go with
  the session's next prompt, and whoever sees the display can read them;
- of the list of steps an agent keeps in the Claude desktop app (the input of
  its tool `mcp__ccd_turn__update_plan`) the hub keeps the steps in the same
  way, at most 120 characters each, and sends the display the one the session
  is at while it works; the hook gets the empty answer all others get;
- of what tools return, the hub looks only at the desktop app's answer to
  `get_usage` in a `PostToolUse` hook and keeps only the plan's limits from it;
- for the names of Codex sessions the hub reads Codex' session index
  (`%USERPROFILE%\.codex\session_index.jsonl`, a fixed path, never one from
  hook data) from its end and keeps only the name of a session it shows; for
  their projects it reads the Codex app's state file
  (`%USERPROFILE%\.codex\.codex-global-state.json`, a fixed path) after it
  changed and keeps only project names and which chat belongs to which; the
  title of a Claude Code session comes from its transcript like its token
  counts;
- for the display after a restart, the hub keeps the sessions it shows in
  its file `sessions.json`: id, folder, title, project, how full the context
  is and the last activity; never a prompt, a question, the agent's last words
  or its steps, an error, a tool's input or a request, and a request never comes back after a restart;
- Codex events reach the hub through Stellwerk's forwarder, which Codex runs
  as a command hook: it derives the hook token from the token file, posts to
  `127.0.0.1` only, prints only the hub's answer and ends at once without a
  hub; the hub checks these events like all others. The forwarder is one file
  in `%LOCALAPPDATA%\stellwerk\codex`, the same in every version, so a
  permission given in Codex outlasts an update. Codex' permission covers the
  command, never what the file holds: whoever can write to your user folder
  could change it, as before in the folder of a release. On macOS and Linux
  the command names node with its full path and quotes both for the shell;
- Cursor's events come the same way, through a forwarder of their own
  (`%LOCALAPPDATA%\stellwerk\cursor`), to an endpoint that takes only four
  kinds of reports and refuses everything else: nothing that arrives there
  can become a request, be held or be allowed. The forwarder passes on the
  event, the session's id, folder and model, how a turn ended and the end of
  an answer, and nothing else of what Cursor hands its hooks (the account's
  e-mail address, prompts, commands, output, the transcript's path). It
  prints nothing and always ends with 0, so it decides nothing in Cursor;
- `stellwerk update` takes a release you downloaded only if it matches the
  `SHA256SUMS` next to it, unpacks it into its own folder (refusing any file
  name that would leave it), runs `npm ci --omit=dev` there and the new
  version's `autostart install` (and `codex install` or `cursor install` when
  those hooks run Stellwerk's forwarder, which it renews), with fixed arguments and no shell;
  it ends and runs only the hub's own task, and the display's when the
  display moves to another screen, and removes only folders named
  `stellwerk-X.Y.Z` in its own releases folder that neither Codex' hooks nor
  the command itself still use (none while Codex' hooks cannot be read); it
  downloads nothing itself;
- `stellwerk hardware install` downloads exactly one LibreHardwareMonitor
  archive, pinned in the code by URL, size and SHA-256, unpacks it only into
  its own folder in Program Files (refusing any file name that would leave
  it), turns on LibreHardwareMonitor's password and blocks its port for other
  machines; that program runs with administrator rights, from a folder only
  administrators can change;
- the start of the hub and the display with Windows runs as the current user
  without elevation;
- the display loads only the hub's own files under a strict Content Security
  Policy and shows hook data and pull request titles as text only.

## What it does not protect against

- Programs that run as you can read the token file, as they can read everything
  of yours, and could sign themselves in as a display.
- Claude Code does not check who answers its hooks. While the hub does not run,
  another user of the same computer could listen on its port and answer in its
  place. On a computer that only you use, this does not matter.

## Especially relevant

Reports are particularly welcome for:

- ways to allow or deny a request without the display, or from another
  machine, another user account or a web page,
- ways around the token, the `Host` or `Origin` check, the display's sign-in
  or the page token,
- requests that end the hub instead of only their own connection,
- hook data that the display renders as HTML or script,
- anything the hooks' own token opens besides reporting events,
- the hub's secret, the GitHub token or the API key of Uptime Kuma appearing in
  a log, a URL, a page or any file other than its own,
- the hub connecting anywhere but `api.github.com`, Uptime Kuma's `/metrics`
  at the address set up and LibreHardwareMonitor on `127.0.0.1:8085`, or to
  them without being set up,
- a hook event that makes the hub read a file outside the transcripts folders,
  or anything of a transcript beyond its token counts and limits reaching the
  display,
- the forwarder printing anything but the hub's answer, sending the token
  elsewhere, or making Codex wait beyond its hook timeout; `stellwerk codex
  install` or `uninstall` changing more of Codex' hooks than Stellwerk's own,
- Cursor's forwarder printing anything or passing on more than named above, a
  card or a decision that comes from Cursor's endpoint, or `stellwerk cursor
  install` or `uninstall` changing more of Cursor's hooks than Stellwerk's own,
- the hub opening anything else than those seven forms of links, a link the
  display wrote, or a session or pull request it does not show; or the
  desktop app's or T3 Code's id of a session reaching the display,
- `stellwerk update` setting up a zip that does not match the `SHA256SUMS`
  next to it, unpacking anything outside its own folder in
  `%LOCALAPPDATA%\stellwerk\releases`, removing folders other than its own
  previous releases or one that Codex' hooks may still run, ending tasks
  other than Stellwerk's own two, or closing Edge windows other than the
  display's,
- the hub running or ending any other task than "Stellwerk hardware", or
  that task starting anything but LibreHardwareMonitor in its own folder,
- `stellwerk hardware install` accepting another file than the pinned one,
  writing outside its folder, or leaving LibreHardwareMonitor's web server
  reachable without the password or from other machines,
- an unanswered or slow hub blocking Claude Code beyond the hook timeouts,
- `stellwerk hooks install` or `uninstall` changing more of Claude Code's
  settings than Stellwerk's own entries,
- `stellwerk autostart install` registering tasks that run with more rights
  or other programs than the ones it shows.
