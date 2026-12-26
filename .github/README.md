# Rain Code

An unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) with extra features and fixes. It follows every official release. It is not affiliated with or supported by T3 Tools. For the official app, use [their releases](https://github.com/pingdotgg/t3code/releases).

## Download

Get the [latest release](https://github.com/Rainnny7/raincode/releases/latest) for 64-bit Windows or Linux. There is no macOS build.

- **Windows**: run the `.exe`. It is not code-signed, so Windows may warn about it on first run.
- **Linux**: make the `.AppImage` executable, then run it.

The app updates itself from this fork, and **Settings** switches it between stable and nightly. It runs beside the official app: threads, projects and settings live in `.raincode` in your user folder. On first start it offers to [move your T3 Code setup over](../docs/user/move-from-official-app.md).

## What's different

Changes that come from a T3 Code pull request link to it. Most need code that only the official nightly has so far. One that stops fitting is left out until it is updated, and the notes of each release say so.

### Stable and nightly

- **Move from T3 Code**: bring over your settings, projects, chats, saved keys and scheduled tasks, on first start or later from **Settings → General**. You pick what moves. Chats need a Rain Code at least as new as your T3 Code.
- **Theme gallery**: browse, try and install the community themes from [t3themes.com](https://t3themes.com) in **Settings → Appearance** or with **Browse themes** in the command palette.
- **One-click pinning**: hover a thread, group or project heading in the sidebar and click the pin, or middle-click it.
- **Alert sounds**: pick a preset or your own sound for finished threads and for threads that need you, in **Settings → General**.
- **Compact usage limits**: every account on one line, with the details a click away.
- **Selection popup switch**: turn off the popup that appears when you select text. The Cite shortcut still works.
- Voice input no longer turns down your microphone for other apps ([#64765](https://github.com/pingdotgg/t3code/pull/64765)).
- Git reads on Windows start fewer extra processes ([#65050](https://github.com/pingdotgg/t3code/pull/65050)).
- Checkpoints work on Windows when a folder holds a file named `NUL` ([#64477](https://github.com/pingdotgg/t3code/pull/64477)).
- Claude's PowerShell commands that mention `#Requires` no longer stall Full access ([#64760](https://github.com/pingdotgg/t3code/pull/64760)).
- The selection toolbar no longer covers the selected text ([#59782](https://github.com/pingdotgg/t3code/pull/59782)).

### Nightly only

**Features**

- **Split view**: read and reply to up to four threads side by side ([#65037](https://github.com/pingdotgg/t3code/pull/65037)).
- **Finish in background**: quit while agents work, and the app closes once they are done ([#63532](https://github.com/pingdotgg/t3code/pull/63532)).
- **Notes on answers**: add a note to the option you pick when an agent asks a question ([#47925](https://github.com/pingdotgg/t3code/pull/47925), [#47929](https://github.com/pingdotgg/t3code/pull/47929)).

**Agents**

- An unanswered Claude question no longer blocks queued messages ([#64710](https://github.com/pingdotgg/t3code/pull/64710)).
- A parent agent hears when its delegated task waits for an approval ([#65061](https://github.com/pingdotgg/t3code/pull/65061)).
- Every subagent request alerts you, not only the first ([#64717](https://github.com/pingdotgg/t3code/pull/64717)).

**Speed**

- Long threads stay fast while an agent works ([#63847](https://github.com/pingdotgg/t3code/pull/63847)).
- New worktrees are prepared while you type. Turn on **Fast worktree checkout** in **Settings → Labs** ([#56559](https://github.com/pingdotgg/t3code/pull/56559)).
- Threads catch up faster, with quicker small database reads ([#56504](https://github.com/pingdotgg/t3code/pull/56504)).

**Small fixes**

- Answers you typed to an agent's question survive a reload ([#63905](https://github.com/pingdotgg/t3code/pull/63905)).
- Windows thread notifications go away by themselves and respect Do Not Disturb ([#64944](https://github.com/pingdotgg/t3code/pull/64944)).

## Branches

| Branch    | Contents                                                                        |
| --------- | ------------------------------------------------------------------------------- |
| `stable`  | The newest official stable release plus this fork's own changes                 |
| `nightly` | An official nightly, updated once a day, plus all of `stable`                   |
| `pr/*`    | One official pull request each, added to the builds that `fork/pulls.json` says |
| `build/*` | Generated for each build. Overwritten every time, do not edit.                  |

## Making a change

Commit it to `stable` and push, and add it to the list above. Within the hour the sync merges it into `nightly` and releases both. To skip the wait, run [Fork sync](https://github.com/Rainnny7/raincode/actions/workflows/fork-sync.yml) by hand.

Keep new code in its own files, and hook it into an official file with as few lines as possible. Fewer changed official lines means fewer conflicts.

## When something does not fit

Nothing blocks the rest. An issue is opened for each case, and it closes by itself once fixed:

- **An official release conflicts**: the branch stays on the newest version that merges. Your own changes still ship.
- **An official pull request does not fit**: the build leaves it out and ships everything else. It is dropped for good once an official release has it.

Point an agent at the issue. It links to [the guide](../fork/AGENTS.md), which has the steps.

## How it works

- [`fork-sync.yml`](workflows/fork-sync.yml) runs [`fork/sync.mjs`](../fork/sync.mjs) every hour. A new official stable is merged by way of `nightly`, which already has its conflicts solved.
- [`fork-release.yml`](workflows/fork-release.yml) builds and publishes one branch. It adds the pull requests with [`fork/add-pulls.mjs`](../fork/add-pulls.mjs), which also leaves out any that fail the checks.
- [`fork/brand.mjs`](../fork/brand.mjs) applies the name, icons, data folder and update address during the build. The branches keep the official files, so branding never causes a conflict.
- [`fork/versions.mjs`](../fork/versions.mjs) numbers the builds. The first build on an official release keeps its version, and later ones look like `0.1.18-fork.1`.
