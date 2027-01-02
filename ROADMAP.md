# Roadmap

As of 2027-01-02. Each stage is useful on its own and brings its own tests. Stages after 1 are proposals
until they are decided.

**Guardrails for every stage** (they keep applying):

- **Local only:** the hub listens on `127.0.0.1`, fixed in the code. No access from other devices, no
  tablet, no tunnel, in no stage.
- **No automatic decisions:** a request is allowed or denied by a person, on the display or in the app.
- **The hub runs nothing:** it answers requests and shows status. Its two exceptions: a tap on the
  display can have it open a session in its app, a pull request, an issue or a failing monitor in the
  browser, through the system and only as seven fixed forms of links it builds itself (since 0.7.0, the
  monitors since 0.9.0, the issues since 0.11.0, T3 Code since 0.21.0); and it runs and ends the task that runs LibreHardwareMonitor (since 0.8.0).
  Stage 4 changes more and gets its own security review first.
- **No outgoing connections** unless a stage needs one for its data source, and then only to that source.
- **Display:** only the hub's own files, strict Content Security Policy, nothing inline, hook data as text
  only. Every text in English and German. Usable with fingers at 1920×720.
- **Tests:** unit tests for the logic, the hub end to end for every change.

### Proposed change to the guardrails

Proposed on 2026-11-07, to be decided before stage 20. Until then the guardrails above stand as they are.
Stages 20 and 21 would have the hub start agents, which "The hub runs nothing" rules out. The proposal
replaces that guardrail with this one:

- **The hub starts nothing by itself:** besides the exceptions above, it may start an agent, and only in
  fixed forms it builds itself (which agent, which mode, which folder, the ticket as data). A read-only
  analysis may start after a person's click on a Jira rule that only a named group may run. Anything
  that writes starts only after a person's tap on the display. Never from the text of a ticket, never on
  an agent's request, never in a mode that skips the agent's own approvals, so every request still comes
  to the display or the app.

"No automatic decisions" stays as it is. The change gets its own security review (see the order below).

---

## Order

Proposed on 2026-11-07, changed on 2026-12-24 after a look at what similar tools offer. Small stages that
touch no guardrail come first; the stages that widen what the hub may do come once there is one threat
model for them. Questions, the first part of stage 22, came earlier and are done (0.13.0): answering them is
what the closest alternatives had and Stellwerk had not. Stage 11, which stood first, is done (0.16.0), and so
is the first step of stage 7 (0.18.0); its other two come once the first was tried on a real Mac and a real Linux.
Part 7 of stage 12, a session stopped at a blocked action, is done as well (0.19.0), and so are the forecast of stage 9,
part 8 of stage 12 and with it the steps of stage 14 (0.20.0). Of stage 8, Cursor is done, as far as its hooks allow (0.22.0).

| # | Stage | Why at this point | Size |
|---|---|---|---|
| 1 | 8, the rest – Copilot CLI and Grok's command line | More agents on the same board | medium |
| 2 | 13 – The agents' own numbers | Statusline and OpenTelemetry replace guessing; stage 9 builds on it | large |
| 3 | 9 – Costs and limits | Needs stage 13's numbers, or its own price table without them | medium |
| 4 | 14 – Progress and review | Branch and pull request at each session | medium |
| 5 | 17 – Shared memory | Read-only check, helps every user at once | small |
| 6 | 18 – The agents as a track diagram | A page of its own, display only | medium |
| 7 | 19 – A window for everyone | Stellwerk without a second screen and without jargon | medium |
| 8 | 15, 16 | Tool statistics, background sessions | medium |
| 9 | 4, 10, 6 | Shortcuts, keys, touch: when the hardware is there | medium |
| 10 | 22, the rest – Plans on the display | Needs to read the plan's file, a new access, and a decision; until then plans stay in the app | medium |
| 11 | 20 – Jira: a proposal first | Needs the guardrail change | large |
| 12 | 21 – Jira: implement on a tap | Needs stage 20 and the guardrail change | large |

Stages 4, 10, 20, 21 and 22 each widen what the hub may do. One threat model for all five,
begun with stage 22 and brought up to date for each of them, costs less than five reviews and keeps their
rules consistent.

---

## Stage 1 – Claude Code sessions and permission requests ✅

Done in 0.1.0 (see [CHANGELOG](CHANGELOG.md)): the hub, the display, the hook setup, the firewall rule,
the start with Windows, the release package and workflow. The acceptance tests passed on the real setup.

---

## 0.2.0 – Four columns, open pull requests, hardware ✅

Done in 0.2.0 (see [CHANGELOG](CHANGELOG.md)): the display in four columns, full screen, in the Azentrius
design system, with errors that say how to fix them; sessions waiting for an answer in the app; the open
pull requests of a GitHub owner with the state of their Actions runs. GitHub is the first data source
outside the machine: read only, with a fine-grained token, nothing but `api.github.com`. Processor,
graphics card and memory from LibreHardwareMonitor, which `stellwerk hardware install` sets up (the first
part of stage 2). Allowing and denying by touch were checked on the real 12.3″ display.

---

## 0.3.0 – Codex, context, questions at the end of a turn ✅

Done in 0.3.0 (see [CHANGELOG](CHANGELOG.md)): the Codex app's sessions and approvals next to the others,
every agent marked alike (the first part of stage 5); how full each session's context is; questions in
the app's box at the end of a turn count as waiting for you; the checks of a pull request as an icon.
Allowing and denying a Codex request on the display were checked on the real setup.

---

## 0.4.0 – Plan usage, red when little is left ✅

Done in 0.4.0 (see [CHANGELOG](CHANGELOG.md)): how much of the Claude and Codex plans' limits is used,
below the hardware, from local sources only (stage 3); the context meter and the limits red from 90 %;
the gauges in one grid, each section under a line. Claude's limits reached the real display through the
desktop app's `get_usage` and are kept across a restart.

---

## 0.4.1 – Names as the apps give them ✅

Done in 0.4.1 (see [CHANGELOG](CHANGELOG.md)): Codex chats with their name and the project the Codex app
files them under, Claude sessions with their title also after a restart of the hub. Checked against the
real Codex app's projects and a desktop app session without a group.

---

## 0.4.2 – Review fixes ✅

Done in 0.4.2 (see [CHANGELOG](CHANGELOG.md)), after an external review of 0.4.1: the display signs in
with a start file only the user can read (another account on the computer no longer gets the
decisions); a broken display connection no longer ends the hub; open Codex questions and the main
agent's questions survive turn ends and subagents; GitHub lists are complete, private repositories of a
person included. The sign-in was checked in a real Edge, also with a second local service that must get
nothing.

---

## 0.5.1 – Hints to the log ✅

Done in 0.5.1 (see [CHANGELOG](CHANGELOG.md)): the status column says when the hub turned requests away
(how many, when and why the last) and when its raw hook log is on, so that `hub.log` gets a look before
something stays missing unnoticed.

---

## 0.5.2 – One filled Allow ✅

Done in 0.5.2 (see [CHANGELOG](CHANGELOG.md)): with several requests waiting, only the oldest fills its
**Allow**, so the display keeps the design system's one filled button on a page. More failing monitors
than fit now scroll, down to the last one.

---

## 0.5.3 – At rest and over a restart ✅

Done in 0.5.3 (see [CHANGELOG](CHANGELOG.md)): the display rests, dimmed, when nothing is new; sessions at
rest make way in one line; `stellwerk update` sets up a downloaded release; Codex' command line is marked
as such; the sessions and since when a monitor fails survive a restart of the hub; the status column's
foot scrolls below its hints; the waiting column's fade follows its scrolling; and a release runs the
browser checks too, now also for the agents, the waiting and the status column and for the display at
rest.

---

## 0.5.4 – Review fixes ✅

Done in 0.5.4 (see [CHANGELOG](CHANGELOG.md)), after a review of 0.5.3: the line of the sessions at rest
keeps the keyboard's focus and a press while the display updates; `stellwerk update` keeps the display on
its screen and asks before it would guess.

---

## 0.6.0 – Updates in one step ✅

Done in 0.6.0 (see [CHANGELOG](CHANGELOG.md)): `stellwerk update` also moves Codex' hooks, starts the hub
again and removes the previous releases; the display says when a newer release is out, folds the last
ten decisions in one line of the status column, opens a session's details on a tap, reminds of a
request that waits long, and goes almost black at night.

---

## 0.6.1 – Task Scheduler read safely everywhere ✅

Done in 0.6.1 (see [CHANGELOG](CHANGELOG.md)): `autostart uninstall` and `hardware` tell a missing task
from one Task Scheduler cannot read, as `update` does.

---

## 0.6.2 – Up to date with the other Azentrius repositories ✅

Done in 0.6.2 (see [CHANGELOG](CHANGELOG.md)): the shared design file in its current state; the README
with known limits, `npm link` after an update and Codex' command line; the security policy with the
supported versions and how fixes are announced; templates for issues and pull requests and a guide for
contributors; the test job requires a dated changelog section.

---

## 0.6.3 – Updates that move the display and keep what Codex runs ✅

Done in 0.6.3 (see [CHANGELOG](CHANGELOG.md)): `stellwerk update` starts a display moved to another
screen again there, closing only its own Edge; a Codex `hooks.json` that cannot be read stops the
update before it changes anything, and keeps the previous releases when it fails only at the end.

---

## 0.6.4 – The display found in any profile path, and placed where it is told ✅

Done in 0.6.4 (see [CHANGELOG](CHANGELOG.md)): the display's Edge is found by its profile folder also
when that folder's path has umlauts; values reach PowerShell unchanged whatever the console's code page;
`update --screen` starts a display again whose task names no full placement.

---

## 0.7.0 – Open it where it is; the last decisions where the requests are ✅

Done in 0.7.0 (see [CHANGELOG](CHANGELOG.md)): a tap opens a session in the Claude desktop app or in the
Codex app and a pull request in the browser; the last decisions moved from the status column to the foot
of the waiting column, show only the last 24 hours, and open over the requests without moving them.

---

## 0.8.0 – LibreHardwareMonitor runs with Stellwerk ✅

Done in 0.8.0 (see [CHANGELOG](CHANGELOG.md)): the hub runs LibreHardwareMonitor's task when it starts,
again when it stops answering, and ends it when it stops; `stellwerk start`, `stop` and `restart` control
the whole of it. After a tap that opens a session or a pull request, the display says at once where it
opens, while the app takes its time; at night it stays readable.

---

## 0.9.0 – How it stands ✅

Done in 0.9.0 (see [CHANGELOG](CHANGELOG.md)): `stellwerk setup` sets Stellwerk up in one go and
`stellwerk teardown` removes it, `stellwerk status` shows what runs and what is set up, the status column
says when a newer LibreHardwareMonitor is due, a failing monitor opens in Uptime Kuma, and the tones are
quieter at night.

---

## 0.10.0 – Fewer lines for Dependabot ✅

Done in 0.10.0 (see [CHANGELOG](CHANGELOG.md)): Dependabot's pull requests of a repository stand behind
one line, which a tap opens in place; drafts are marked in front of their title, and a conflict with the
base is shown.

---

## 0.10.1 – Marks as icons ✅

Done in 0.10.1 (see [CHANGELOG](CHANGELOG.md)): a conflict and a draft are small icons in front of a pull
request's title, so the title keeps its room.

---

## 0.10.2 – GitHub's answer in the log ✅

Done in 0.10.2 (see [CHANGELOG](CHANGELOG.md)): when the list of pull requests cannot be brought up to
date, the log names the question that failed with GitHub's status, or why it got no answer.

---

## 0.11.0 – A second page: calendar and tasks ✅

Done in 0.11.0 (see [CHANGELOG](CHANGELOG.md)): a swipe goes from the agents to a page with the
calendars' events and the open tasks, with the GitHub issues assigned to you; a new request takes the
display back at once. Next: a page of shortcuts that open links and apps and send key presses, after a
security review of its own (stage 4).

---

## 0.11.1 – The pages' tabs in the status column ✅

Done in 0.11.1 (see [CHANGELOG](CHANGELOG.md)): the dots below the pages, which looked like part of the
middle column, are now a row of tabs in the status column, an icon for each page, and a tap on one goes
there. Five fit, for the pages still to come.

---

## 0.11.2 – Security update ✅

Done in 0.11.2 (see [CHANGELOG](CHANGELOG.md)): a newer version of the library behind the connection
between hub and display, which fixes ways to exhaust the hub's memory or processor.

---

## 0.22.0 – Cursor: at work or done ✅

Done in 0.22.0 (see [CHANGELOG](CHANGELOG.md)): the first part of stage 8. A probe on 2027-01-02 with the desktop app on
Windows showed what its hooks tell: a prompt, an answer, the end of a turn and how it ended. It also showed what they do
not tell, so the display has no cards for Cursor and says that it cannot know whether Cursor waits.

---

## 0.21.0 – Sessions of T3 Code ✅

Done in 0.21.0 (see [CHANGELOG](CHANGELOG.md)): not a stage of its own, it came from using both. Claude and Codex run
their hooks in T3 Code as well, so their sessions were on the display already, but without a word about where they run.
Now they say it, Claude's questions from there can be answered on the display, and a tap opens the thread. A token for
T3 Code would show its other agents and Codex' threads too, but also open every conversation in full; the hub has none.

---

## 0.20.0 – Does the plan last, and which step is it at ✅

Done in 0.20.0 (see [CHANGELOG](CHANGELOG.md)): the forecast of stage 9 and part 8 of stage 12, which is the first part of
stage 14 as well. A limit that does not last says until when it does; a session's details name the step it is at.

---

## 0.19.0 – Stopped at a blocked action ✅

Done in 0.19.0 (see [CHANGELOG](CHANGELOG.md)): part 7 of stage 12. A session whose turn ended at an action that auto
mode blocked waits for you instead of looking done.

---

## 0.18.0 – macOS and Linux, set up by hand ✅

Done in 0.18.0 (see [CHANGELOG](CHANGELOG.md)): the first step of stage 7. The hub, the display and the hooks of Claude
Code and Codex work on macOS and Linux; what starts them there is still the user, by hand.

---

## 0.17.0 – The hooks' own token ✅

Done in 0.17.0 (see [CHANGELOG](CHANGELOG.md)): the first part of stage 7. The hooks need no environment variable any
more, which macOS and Linux do not have for apps, and what they carry can only report. Tried with Claude Code: a token
written into a hook's header arrives, on its own and without a program that would have to start for every event.

---

## 0.16.0 – Errors that say so ✅

Done in 0.16.0 (see [CHANGELOG](CHANGELOG.md)): stage 11 without its stop. A turn that ended at an error went on
showing "Working"; now it is red and says why. Such errors are rare (6 of about 3,500 turns), but each of them
stood there unnoticed. Why the stop was dropped is under [Not planned](#not-planned).

---

## 0.15.1 – A calmer agents column ✅

Done in 0.15.1 (see [CHANGELOG](CHANGELOG.md)): with real sessions the second line held six things and cut most of
them. Now a session is one row, with an icon for its state and a whole name; the words stand in its details.

## 0.15.0 – Names in full, and compaction ✅

Done in 0.15.0 (see [CHANGELOG](CHANGELOG.md)): the last two parts of stage 12. A look at the real sessions
since June moved their weight: names were cut far more often than they were alike, and after a compaction the wrong
context value was the nuisance, not the wait.

---

## 0.14.0 – Clear at a glance ✅

Done in 0.14.0 (see [CHANGELOG](CHANGELOG.md)): the display had gained something with each version and lost its
overview. Three columns instead of four, two lines per session, colour only for what needs you, the card's
buttons always in view. With it parts 4 and 5 of stage 12: a session's last words, and what is newly done.
The four rules that keep it so are in [CONTRIBUTING](CONTRIBUTING.md).

---

## 0.13.1 – Codex' hooks survive an update ✅

Done in 0.13.1 (see [CHANGELOG](CHANGELOG.md)): Codex ran the hooks only until the next update, because their
command named the version's folder and Codex asks again for every changed command. The forwarder now lies in the
same place in every version. Open: `stellwerk status` cannot say whether the hooks are allowed, as that stands
in Codex' `config.toml`, a file Stellwerk does not read.

---

## 0.13.0 – Questions are answered on the display ✅

Done in 0.13.0 (see [CHANGELOG](CHANGELOG.md)), the first part of stage 22: a card with every question and its
options, picked by tap and sent; "answered" only once Claude Code went on with these answers. Plans stay in the
app for now.

---

## 0.12.3 – Allow counts only for what was seen ✅

Done in 0.12.3 (see [CHANGELOG](CHANGELOG.md)): a long command has to be read to its end before **Allow** works,
and a card that has only just moved under the finger takes no tap. Both found in the security review of stage 22.

---

## 0.12.2 – Hidden characters are written out ✅

Done in 0.12.2 (see [CHANGELOG](CHANGELOG.md)): a command with characters that hide or reverse text could look
like another one on its card. Found in the security review of stage 22.

---

## 0.12.1 – Plans are answered in the app ✅

Done in 0.12.1 (see [CHANGELOG](CHANGELOG.md)): **Allow** on a plan had no effect, found in the probe for
stage 22. Until that stage a plan goes straight back to the app, as a question does. Next: stage 22, which
begins with its own security review.

---

## 0.12.0 – What a session runs with, how its turn ended ✅

Done in 0.12.0 (see [CHANGELOG](CHANGELOG.md)): parts 1 and 2 of stage 12.

---

## Stage 2 – System values and alerts ✅

CPU, memory and temperatures from LibreHardwareMonitor: done in 0.2.0. Server and app alerts from Uptime
Kuma in the third column: done in 0.5.0 (see [CHANGELOG](CHANGELOG.md)). The hub reads Uptime Kuma's
`/metrics` with an API key that opens nothing else; what is down stands out, retrying is quieter, what
works is a number.

---

## Stage 3 – Usage of Claude and ChatGPT ✅

How much of the plans' limits is used: done in 0.4.0 (see [CHANGELOG](CHANGELOG.md)), below the
hardware, from local sources only. Claude's limits from the desktop app's tool `get_usage`, whose answer
the `PostToolUse` hook carries when a session calls it; Codex' limits (those of the ChatGPT plan for
Codex) from its transcripts. Not possible without a connection to another machine: the limits of chats in
ChatGPT, and Claude's limits for Claude Code in a terminal without the desktop app.

---

## Stage 4 – Shortcuts

A page of buttons, a swipe or a tap on its tab away like the calendar, that open links and apps and send key presses (chosen
on 2026-11-06: no scripts, no Home Assistant). The hub would then do things itself, so this stage begins
with its own security review, and with a probe of how a key press reaches the app it is meant for while
the display's window has the focus. Not to be confused with stage 10, whose keys only answer requests.

---

## Stage 5 – Codex agents ✅

The Codex app for Windows: in 0.3.0, after a probe of the app (it runs command hooks once they are
allowed, and shows its own approval card only after the hook). The usage of the plan, which Codex records
in its transcripts (`rate_limits`), in 0.4.0. The command line in 0.5.3: it uses the same hooks, so its
sessions came already; now they are marked "Codex CLI", and their cards hand over "In the terminal".

---

## Stage 6 – Touch

Fine-tuning for touch on the 12.3″ display. The start with Windows and the fixed full-screen window on
the second screen came with stage 1.

---

## Stage 7 – macOS and Linux

Decided on 2026-11-03; the steps are proposals. Stellwerk on macOS and Linux as on Windows, accepted on
the real setup: a MacBook and a mini PC with Linux. The hub, the display and the hooks of Claude Code and
Codex stay the same; what differs is how Stellwerk is set up around them. In three steps, each a release
of its own:

1. **A portable core ✅** Done in 0.17.0 (the hooks' own token) and 0.18.0 (see [CHANGELOG](CHANGELOG.md)):
   Stellwerk set up by hand on macOS and Linux, with its files in each system's usual place and only for their
   user, and a merge waits for the tests on all three systems. Still to come: the acceptance on a real Mac and a
   real Linux; so far only the machines of the `test` workflow ran it.
2. **Start at logon and the display.** A LaunchAgent (macOS) and a systemd user unit (Linux) start the
   hub; the display opens in Chrome or Edge in kiosk mode with a profile of its own. Under Wayland an app
   cannot place its own window on a screen, so the README says how to put it there. `setup`, `status`,
   `update` and `teardown` know all three systems.
3. **Hardware values.** On Linux processor, graphics card and memory from `/sys/class/hwmon` and
   `/proc`, without root. NVIDIA cards report their values only through `nvidia-smi`, a program the hub
   would have to run: to be decided. macOS has no supported way to read temperatures without root, so
   the hardware rows stay off there at first.

To be decided: the firewall rule. On Windows it is a second layer next to the fixed address. On macOS
and Linux a rule needs root; without it the fixed address `127.0.0.1` is the only layer, and
`stellwerk status` says so (since 0.18.0). Claude's plan usage still needs the desktop app (see stage 3).

---

## Stage 8 – Cursor, GitHub Copilot CLI and Grok Build

Cursor decided on 2026-11-03, Grok Build on 2026-12-29; Copilot CLI proposed. On the desktop the first two are one
program by now: Cursor's app is called Grok Build since 2026-11-30. Only the command lines are two. Not planned: Gemini CLI and
Antigravity. Their sessions appear next to the others, marked "Cursor", "Copilot CLI" and "Grok". All three
run command hooks, so their events come through a forwarder, as Codex' do. Each starts with a probe of the
real app, as Codex did (stage 5). Cursor's status is done (0.22.0).

- **Cursor, status: done in 0.22.0.** Found in the probe: every turn ends with one `stop`, also a stopped one; the end
  of a session is not reported; the token counts at the end of a turn add up all its requests, so they say nothing about
  the context; no link leads to a session; each hook costs about half a second. Hence hooks only where a turn begins
  and ends.
- **Cursor, approvals: open.** `beforeShellExecution` and `beforeMCPExecution` run before *every* command, not
  only before those Cursor would ask about, and nothing says when it asks. In the probe it did not ask at all. So there
  are no cards for Cursor until there is a way to hold only what it would ask.
- **Cursor's command line** (`cursor-agent`) runs fewer hooks than the editor: in 2026 its forum lists
  shell commands, file edits, tools, `stop` and `sessionStart`. A report from August 2026 says it runs no
  hook at all on Linux while the same version does on macOS. The probe covers the editor and the command
  line on each of the three systems, on the real mini PC for Linux.
- **Copilot CLI, with approvals.** It has an event of its own for a permission request, besides
  notifications, sessions and subagents, so its requests can become cards as Claude Code's do. Its
  HTTP hooks require `https://` for approvals; the forwarder talks to `127.0.0.1` instead. Its hook
  file has a schema of its own (`{"version": 1, "hooks": …}` with `timeoutSec`).
- **Grok Build, status first.** By its documentation its hooks report a session's start and end, prompts,
  tools, subagents, compactions, notifications and the end of a turn, also at an error. There is no event for
  a permission request: only `PreToolUse`, which runs before every tool and lets it run when the hook takes
  too long. So its requests stay in Grok, as with Cursor, until a probe shows a way to hold only what Grok
  would ask.
- **Grok reads Claude Code's hook files too.** The probe shows first whether that includes the user's own
  settings file, where Stellwerk's hooks stand. Then Grok's events would arrive at Claude Code's addresses:
  they must not show up as a Claude session, and never as a request that can be allowed. It also shows
  whether Grok's HTTP hooks could carry the hook token, which would save the forwarder.
- **Or Grok's own session files.** PhoneBox shows Grok's sessions without any hook, from the files under
  `~/.grok/sessions`: folder, state, model, effort and tokens. The probe compares both ways, how soon a change
  shows and what the files leave out. Reading them would be a new source for the hub, a decision of its own.
- **Context and costs** where transcripts or hooks carry token counts, to be probed.

---

## Stage 9 – Costs and limits

Costs decided on 2026-11-03, the details are proposals; the limits' forecast proposed on 2026-11-07 and done in 0.20.0.

- **Costs.** What each session's work would cost at the providers' API prices, from the token counts in
  its transcript: input, output, cache reads and cache writes, per model. The hub reads a transcript once
  to its end and from then on only what is new, instead of only its last lines as today. The prices are
  pinned in the code, like LibreHardwareMonitor's version, and a setting `prices` adds or overrides them;
  a model without a price shows "no price", not a guess. A session's details show its cost, the status
  column the day's total. Where stage 13 brings the agents' own figures (`cost.total_cost_usd` from
  Claude Code's statusline, `claude_code.cost.usage` from its telemetry, `token_usage` from Codex'
  `PostModelRequest`), they take the place of the hub's own sums.
- **A budget.** An optional budget for the day (`dailyBudget`, in the currency of the prices): from 80 %
  of it the day's total needs attention, from 90 % it is red, as the plan usage is. Without a budget the
  total is only a number.
- **The plans' windows.** ✅ Done in 0.20.0. The plan usage of stage 3 says when a limit does not last until its window
  starts again ("runs out Fri"), reckoned from the share used and the share of the window that has passed. Looked at
  against the values recorded from October to December 2026: in the one week that reached its limit 97 of 105 values would
  have warned, and none in the weeks that did not; the limit came 4 to 26 hours before the forecast, so it names the day
  and not the hour. It says nothing before a fifth of the window has passed.

On a plan this is what the work would cost on the API, not what is billed, and the display says so. The
agents' own cost figures are estimates too, not invoices. No connection to another machine: no prices are
fetched.

---

## Stage 10 – Keys for decisions

Decided on 2026-11-03; the details are proposals. Answering requests without the touchscreen. Not to be
confused with stage 4: its buttons open links and apps and send key presses, these keys only answer
requests.

- **A Stream Deck plugin** (Elgato's SDK, TypeScript; Windows and macOS). One key per session shows its
  status; three keys answer the oldest request: Allow, Deny, In the app.
- **Switching.** A key, or a dial of the Stream Deck+, picks the next session that waits for an answer
  in the app and opens it there, as a tap on the display does today.
- **Keyboard shortcuts** that work while another window has the focus need a helper on each system
  (on macOS with the permission for accessibility): after the Stream Deck, if at all.
- **Patterns that proved themselves** (proposed on 2026-11-07): Allow takes two presses, against an
  allow by accident, as TurnDeck does. One tap picks a session, a second within 350 ms brings its window
  to the front, as Codex Micro does. The keys' colours follow Codex Micro's, which have become a common
  language: white idle, blue working, green done and not yet seen, amber needs you, red error.

**First, the plugins that exist** (added on 2026-12-24). There are free Stream Deck plugins for Windows
that show each session on a key and allow a request by holding it, "Coding Agents" (MIT) among them. One
of them is tried before a plugin of Stellwerk's own is written. The probe shows what happens when two
programs hold the same request through hooks of their own, and whether the plugin keeps to the rule below.

The rule: a key decides only the oldest request, and only while a signed-in display shows its card in
full, so a decision is still made where it is read. No "always allow", no key for several requests at
once. A second kind of client that can decide changes the hub's security, so this stage begins with its
own security review.

---

## Stage 11 – Errors ✅

Decided on 2026-11-03 as "Errors and a stop"; done in 0.16.0 without the stop.

- **A session that failed.** ✅ Claude Code's `StopFailure` comes in place of `Stop` when a turn ends at an error and
  names its kind (`rate_limit`, `server_error`, `authentication_failed`, `billing_error`, `model_not_found`,
  `max_output_tokens` and more); its answer is ignored. The probe of 2026-12-28 in the desktop app, with a model that
  does not exist: it comes over HTTP, the message stands in `last_assistant_message`, and neither `Stop` nor
  `idle_prompt` follows, so without it a session shows "Working" for good.
- **After a limit.** ✅ `quota_auto_resume_fired` and `quota_auto_resume_stale` are taken from the documentation; they
  did not come up in the probe.
- **Codex, left out.** Its hooks have no event for a failed turn. `PostModelRequest` carries `status` and `error`, but
  runs with every request to the model, and a new hook would have to be allowed by hand; in four weeks of
  sessions no turn failed.
- **The stop** is dropped, see [Not planned](#not-planned).

---

## Stage 12 – What each session is doing ✅

Proposed on 2026-11-07, from the research of November 2026; part 2 and "not yet looked at" in part 5
added on 2026-12-24. Today a row says *that* a session waits; these parts say what it runs with, how its
turn ended and *why* it waits. All display only, in small releases. **Done: 1 and 2 in 0.12.0, 4 and 5 in
0.14.0, 3 and 6 in 0.15.0, 7 in 0.19.0, 8 in 0.20.0.**

1. **Model, effort and permission mode as chips.** ✅ From Claude Code's tool, permission and turn-end hooks
   (since 2.1.345) and Codex' events. Since 0.15.1 they stand in a session's details; only the
   mode that skips every check has an icon in its row, an open lock. The probe of 2026-12-25 showed that the window
   the hooks name is the model's (1M), while the desktop app may count with a smaller one (400k): the
   app's figure goes first. `PermissionDenied` is taken from the documentation; it did not come up in the
   probe.
2. **How a turn ended.** ✅ "Done · still running" from `background_tasks` in `Stop`, "Stopped" from the
   `Interrupt` hook, which comes over HTTP in the desktop app too. Before, a session stopped in the middle
   of an answer went on showing "Working". Open: a request allowed in the app may keep its card on the
   display while its command still runs.
3. **Compaction.** ✅ "Compacting" with how long while it runs, from Claude Code's `PreCompact` and
   `PostCompact`, and an empty context value after it until the next answer. The details say when it was last,
   by hand or by itself. Left out: the summary (`compact_summary`), which is long and holds the whole session;
   how often, which the hub could not tell after a restart; and Codex, whose compactions are rare and whose new
   hooks would have to be allowed by hand.
4. **Why it waits, and its last words.** ✅ Instead of "waits for you": a question, idle after a turn, a
   dialog of an MCP server, a limit it waits out (the notification types `idle_prompt`,
   `agent_needs_input`, `elicitation_dialog`, `quota_auto_resume_*`). Below it the agent's last one or two
   sentences, shortened, as text only, from `last_assistant_message`: both agents' `Stop` carries it, Claude
   Code's since 2.1.47. In its `StopFailure` the field holds the error's text instead (stage 11). Done so, but
   idle after a turn counts as done, not as waiting: nobody is asked anything. The words are kept in memory only.
   The limit a session waits out came with stage 11.
5. **Who waits longest, and what is new.** ✅ Within each group of the order that exists today, the longest
   wait first. A count on top ("3 · longest for 4 min"). A session that finished keeps a mark, "Newly done",
   until it is tapped or gets its next prompt. The pin for a session that is to stay on top was dropped: what
   needs you is on top by itself.
6. **Names that tell sessions apart.** ✅ The name has the first line for itself, so it is rarely cut. Sessions
   of the same name get the folder behind it, or since when the hub knows them, also on their cards. The branch
   is in no hook and mostly the same for such sessions; it comes with stage 14. The colour of `/color` is in no
   hook either.
7. **Stopped at a blocked action.** ✅ In auto mode Claude's own check can block an action without asking anybody
   (`PermissionDenied`). Mostly the agent finds another way. When it ends its turn there instead, the session
   stands under "Waiting for you" with that reason, until the next prompt. Only the main agent's. The first plan
   was to count it only when no other tool ran between the block and the end of the turn. Eight real cases said
   otherwise: the three where the agent gave up had up to three tools in between, the others eight or more. So three
   are the limit. Display only: the action cannot be allowed from there. The idea comes from T3 Code, which marks such
   threads "Needs you".
8. **What it is doing right now.** ✅ The step the agent itself names, from the list the Claude desktop app keeps for a
   turn: "2 of 4 · Skip a broken file and note it", in a session's details. It comes with `PostToolUse`, which the hub
   gets anyway. The first plan was one word from the kind of tool ("reads", "edits", "tests"), with a hook before every
   tool; why not, is under [Not planned](#not-planned). The idea comes from PhoneBox.

**How the events come.** Claude Code's `SessionStart` takes no HTTP hooks, so the parts that need it get
a small command forwarder for Claude Code, like Codex' (called as `node "<path>"`, no `.cmd` shims). New
fields need new versions of the agents (for example `TaskCreated` from Claude Code 2.1.290); the hub takes
what comes and leaves out what does not, without an error. Events that could block (`PreCompact`,
`TaskCreated`, `TaskCompleted`, `Stop`) are only observed: the hub answers at once and empty, so no
decision comes in through the back door. Whether Codex' hooks fire reliably on Windows is disputed (open
issues on hooks that never run and on quoted paths): the transcripts stay the fallback, and each part is
checked on the real setup.

---

## Stage 13 – The agents' own numbers

Proposed on 2026-11-07. Two ways for the agents to send their own figures to the hub, both incoming on
`127.0.0.1`, neither an outgoing connection. They are the base for stage 9.

1. **A statusline bridge for Claude Code.** A small statusline script hands the JSON that Claude Code
   gives every statusline to the hub, and prints the user's own statusline unchanged if there is one. It
   brings the session's cost (`cost.total_cost_usd`), the context's exact share
   (`context_window.used_percentage`, counted against the auto-compact window since 2.1.336), the plan's
   windows with their reset (`rate_limits.five_hour`, `seven_day`), the session's name, worktree,
   repository and pull request. Claude Code starts the script, not the hub, as with Codex' forwarder. To
   be probed: whether the desktop app runs a statusline at all (likely only the terminal), so the hooks
   stay the main source. A minimum version, because of a fixed bug with summed instead of current token
   counts. No call to the unofficial usage endpoint some statuslines use: that would be an outgoing
   connection.
2. **A local OpenTelemetry receiver.** The hub takes OTLP over HTTP in JSON on `127.0.0.1`
   (`/v1/metrics`, `/v1/logs`). Claude Code: `CLAUDE_CODE_ENABLE_TELEMETRY=1`, the exporters `otlp`, read
   at its start only; metrics every 60 s, events every 5 s. Codex: `[otel]` in `~/.codex/config.toml`
   only, not per project, with `otlp-http`. From this: cost and tokens per session and model, API errors,
   the length of turns, and how many requests were decided by settings and how many by a person.
   Prompts stay out (`OTEL_LOG_USER_PROMPTS` and Codex' `log_user_prompt` off). Codex sends metrics to
   OpenAI by default unless `analytics.enabled = false`; the README says so, and `stellwerk setup` changes
   nothing in Codex' configuration without asking.

---

## Stage 14 – Progress and review

Proposed on 2026-11-07. Review is the second bottleneck after attention, so the display shows how far a
session is and where its work lands.

- **Tasks.** ✅ For the Claude desktop app done in 0.20.0, from its own list of steps, without a bar: how many steps are
  left says nothing about how long they take. Open: Claude Code in a terminal (`TaskCreated` and `TaskCompleted`,
  `task_subject`, from 2.1.290) and Codex, where a probe first shows whether its plan reaches the hub.
- **Branch, worktree and pull request at the session.** The folder comes with every event (`cwd`,
  `CwdChanged`), worktree and pull request with stage 13's statusline. A session that opened a pull
  request shows its number with the checks the display knows already, and moves to a group "ready for
  review". For Codex the pull request is found by its branch through `api.github.com`, which is a data
  source already. The hub runs no `git` for this, and never registers `WorktreeCreate`, which replaces
  git's own behaviour.

---

## Stage 15 – Tool statistics

Proposed on 2026-11-07. Which tools and commands run how often and how long, and how often they fail,
by day and week, from the `PostToolUse` and `PostToolUseFailure` events the hub gets already. It shows a
session that runs in circles, for example tests that fail again and again. The length needs the time of
`PreToolUse` too, observed only, if the events do not carry it. Kept on this computer for a limited time
(30 days unless set otherwise), next to the audit log.

---

## Stage 16 – Background sessions

Proposed on 2026-11-07. Claude Code's agent view (`claude agents`, a research preview) runs sessions with
no terminal. They appear like the others, marked "background". Their notifications `agent_needs_input`
and `agent_completed` come as hooks; each such session has `CLAUDE_JOB_DIR`, which shows it is one, if the
probe finds a way to see it from a hook. The supported way to read their state is `claude agents --json`,
a program the hub would run: to be decided, either hooks only or a narrow exception of its own. The files
under `~/.claude/jobs/` are not read, as Claude Code's documentation asks.

---

## Stage 17 – Shared memory

Proposed on 2026-11-07. Agents work better when they share their rules and memory, and it is easy to
miss that one of them does not. For each project the display knows from its sessions, the hub checks, by
reading only:

- whether there is an `AGENTS.md`, and whether `CLAUDE.md` takes it in (`@AGENTS.md`), so Claude Code,
  Codex and Cursor follow the same rules;
- whether Cursor has rules of its own for the project (`.cursor/rules`);
- whether Claude Code (`~/.claude.json`, `.mcp.json`), Codex (`~/.codex/config.toml`) and Cursor
  (`~/.cursor/mcp.json`) have the same memory server among their MCP servers.

The result is a light per project with one sentence of advice ("Codex does not know the project's rules:
add an AGENTS.md"). The advice comes from fixed rules in the hub, not from a model. The hub reads only
the names of MCP servers, never their addresses, keys or environment, and shows nothing but those names.
Fixing what it finds stays the user's or the agent's job; a button that writes the file would need the
guardrail change.

---

## Stage 18 – The agents as a track diagram

Proposed on 2026-11-07. A page of its own, a tab away like the calendar: each session as a track, its
subagents and teammates branching off it, each with its state in the colours of stage 10 (working,
waiting, done, error), its task from stage 14 and how full its context is. A signal box's track diagram,
which is what Stellwerk is named after. From `SubagentStart` and `SubagentStop` of both agents, which the
hub gets already, and the teammates of Claude Code's agent teams (`teammate_name`). Display only; a tap on
a track opens the session's details as on the first page. Drawn by the hub's own code, without a library
from outside, under the display's Content Security Policy.

---

## Stage 19 – A window for everyone

Proposed on 2026-11-07. Stellwerk for people who work with agents but are not developers, and who have no
second screen.

- **Any window.** The display also as an ordinary window on a laptop's screen, its columns stacked when
  the window is narrow. The second screen at 1920×720 stays the main case and keeps its layout.
- **Plain words.** A setting `language: "plain"` puts every state and hint in everyday words ("Claude
  asks whether it may delete a file") in English and German.
- **What a request means.** A permission card gets one line above the full input that says in plain
  words what it would do and how risky it is: delete, overwrite, run, send over the network. The line
  comes from fixed rules in the hub, not from a model, and never takes the place of the full input; a
  request no rule knows says so.
- **A setup that explains.** `stellwerk setup` says what each step does and why, and stops before each
  change to an agent's settings.

Depends on stage 7 for the Mac.

---

## Stage 20 – Jira: a proposal first

Proposed on 2026-11-07; needs the guardrail change. A Jira work item or epic gets a proposal from an agent
the person chooses, in plain words, before anyone writes code. Jira can itself assign work to cloud
agents (Claude's, for example, works in a cloud sandbox and in a GitHub repository); this stage
is the way for agents on the user's own computer, with any git host, under Stellwerk's eyes.

1. **Started in Jira.** A Jira automation rule with a manual trigger, run from the work item's actions,
   asks which agent (a list: Claude Code, Codex, later Cursor) and sets a label. Only a named group may
   run the rule. Typed fields, not free text, choose the agent.
2. **Fetched by the hub.** The hub cannot be reached from outside and stays so: it asks Jira every
   minute for labelled work items (JQL), with an API token kept like the others (readable by the user
   only, never logged, never sent to the display). A setting maps Jira projects to folders on this
   computer. The connection goes to Jira only, its data source.
3. **Analysed, read only.** The hub starts the chosen agent in a fixed form: Claude Code with `claude -p`
   in plan mode and read tools only, Codex with `codex exec --sandbox read-only`. No network tools, no
   MCP servers. The ticket's text goes in as data, marked as such: anyone who can write in Jira can write
   instructions into it. A fixed instruction asks for at most five sentences without jargon: what is to
   be done, in which steps, how much work, what can go wrong, one agent or several. One analysis per
   project at a time, with a time limit.
4. **Answered twice.** The proposal comes back as a comment on the work item and as a card on the
   display, with **Implement** (stage 21) and **Discard**.

Begins with its own security review.

---

## Stage 21 – Jira: implement on a tap

Proposed on 2026-11-07; needs stage 20 and the guardrail change. A tap on **Implement**, on the display
only, never in Jira, has the hub create one worktree per part of the proposal, on a branch named after
the work item, and start the agents there in fixed forms and in a mode that asks, so their requests come
to the display or the app as in any session. A run without a terminal may deny what it would ask
instead, which is safe but stalls; the probe shows which way of starting keeps the requests coming. At
most as many agents at once as a setting allows. Their sessions run as all others do on the display, in
the track diagram of stage 18. When they are done, the work item gets a comment with the branches and,
with stage 14, the pull requests. The hub never merges, never pushes by itself and never decides a
request.

Begins with its own security review.

---

## Stage 22 – Questions and plans on the display

Proposed on 2026-12-24. Similar tools for the desktop answer questions and show plans in place.

- **Answering a question.** ✅ Done in 0.13.0: the options the agent offers; an answer in one's own words
  stays in the app, one tap away.
- **Reading a plan.** A card for `ExitPlanMode` shows the plan as formatted text, built from elements by
  the display's own code and never as HTML, with **Approve**, **Keep planning** and **In the app**. It says
  in which permission mode the session goes on.
- **Codex** keeps the hint and the tap that opens its app: no supported way to answer its questions from
  a hook is known.

**What the probes showed** (2026-12-25 and 2026-12-27, Claude desktop app on Windows):

- The `PermissionRequest` hook that Stellwerk has already takes the answer: `allow` with `updatedInput`, the
  questions with their `answers`, or the plan as it came. A bare `allow` leaves a plan open. Questions got a
  hook of their own all the same, so that they can wait longer than a permission.
- The app shows its own question at the same time, so nobody at the keyboard waits. With `PreToolUse` it
  would show only after the hook has returned; that way is dropped.
- After an answer in the app the hook's connection stays open. Only `PostToolUse` tells, with another
  input than the request, so the card has to be matched by the tool and not by its input.
- A plan approved by the hook puts the session back into the mode it had before the plan. In a mode such as
  auto, what follows then passes Stellwerk by. The app's own card sets the mode itself.
- What is approved is the plan's file at that moment, not the plan the hook was given. A display would have to
  read the file right before, compare it with what it showed, and leave it to the app when they differ.

**Security.** The hub sends only what a person tapped, checked against the options of that very request,
and a plan only as it came. Without an answer the hook returns empty and the app asks as before. The security
review was done before the questions; plans need the file access above and a decision first.

---

## Not planned

From the research of November 2026 and earlier decisions; each would break a guardrail or turn
Stellwerk from a display that decides with a person into a remote control:

- **Approving by rule:** "always allow", automatic approval, prompt or agent hooks that decide through
  a model.
- **Access from other devices:** the local network, mDNS, Bluetooth or Wi-Fi devices, tunnels.
- **Starting sessions, sending prompts, creating or merging worktrees** as orchestrators do. Stages 20
  and 21 would allow exactly their fixed forms, once decided, and nothing beyond them; merging never.
- **Switching accounts and asking the providers for quotas,** or rewriting an agent's login.
- **Summaries of sessions by a model:** that would send session content to an AI service. The display
  shows the agent's last words as text instead (since 0.14.0).
- **A stop on the display** (dropped on 2026-12-28; it was the second half of stage 11). A hook can end a turn with
  `continue: false`, but only when it is asked, between two tools. Of 75 real stops 61 fell into a running tool,
  often a long one, so a tap would have acted within ten seconds in less than one case in five; the app's own button
  acts at once, and a session's details open it there. In a subagent it ends only the subagent.
- **A word for the kind of tool that runs,** as "reads" or "tests" (dropped on 2026-12-31; it was the first plan for part 8
  of stage 12). Of the time in about 61,000 tool calls two thirds were shell commands, so it would have said "runs a
  command" most of the time and changed every few seconds; "tests" could only be read from the command itself. And it takes
  `PreToolUse`, whose answer can allow, deny or change every call before it runs, while Claude Code does not check who
  answers.
- **Messages between sessions or answers typed into a session,** and speaking to agents: the hub would have to write
  prompts into sessions, and anything that reaches the hub could then instruct them. An idle session calls no hook
  and could not be reached anyway. Picking one of the options an agent offers is not that; it works since 0.13.0.
- **Approving from a phone, and push messages** (looked at again on 2026-12-24): Claude's Remote Control
  and Codex in the ChatGPT app do this themselves.
- **Sessions on other machines over SSH,** as some similar tools show them: the hub would need a tunnel.
- **A full transcript browser with Markdown:** short extracts as text only.
- **Gemini CLI and Antigravity** (decided on 2026-11-03).

---

## Technical debt

| Topic | Proposal |
|---|---|
| Shared design files (`azentrius.css`, fonts) are copies | keep them byte-identical with the other Azentrius add-ons; change them only together |
