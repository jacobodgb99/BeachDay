# Agent Console flows, states and copy

Owner: Wren (UX). Visuals: Sable. Build: Otto (`console/**`, `src/console/**`), with Remy for shared components. Tests: Tess.
Status: **design for build wave 2**, written 2026-12-15, for D-007 (accepted 2026-12-14) and D-003. The API is `src/types/console.ts` (Ellis) and `docs/04-agent-console.md`. Sign-in, expired, denied, re-auth and two-step screens are already designed in `docs/design/ux/auth-flows.md` §4.7–4.9 and are only referenced here.
Copy: `src/copy/console.en.json` (this file), `src/copy/auth.en.json` (sign-in), `src/copy/en.json` (footer, update toast).

## 1. The short version

1. **One person uses this page: the project lead.** It is a work tool, but it still follows the rules of the app: plain words, every state designed, 44 px targets, no gesture without a button.
2. **Nothing from the console shows until the server says yes** (`GET /api/agents` returns 200). Signed out, not allowed or unavailable each get their own screen (section 3).
3. **The risky moment is Approve.** It sits at the end of the diff, not in a sticky bar, so the lead reads first. It asks for confirmation, names the files and the flags, and is never retried by the app (section 8).
4. **Every API error code has a message.** The table in section 11 covers all 23 codes in `API_ERROR_STATUS`, the two stream codes, the job failures and the proposal statuses. "Nothing was changed" appears only where the server refused before it claimed the proposal.
5. **Text from agents, jobs and diffs is always plain text** (`textContent`). Replies are not rendered as Markdown. Lines keep their breaks with `white-space: pre-wrap`.
6. **Drafts live in memory only** (console rules §7). A reload clears them, and the toast says so.

## 2. Addresses and screens

The page keeps its place in the **URL hash**, so a reload or a bookmark returns to the same screen. Job and proposal ids are not credentials, and nothing goes to storage (console rules §7). Credentials never go in the URL.

| Hash | Screen | h1 |
|---|---|---|
| `#/` (or none) | Agent list | `console.title` ("Agents") |
| `#/agents/<id>` | Chat with one agent | `chat.title` |
| `#/jobs/<jobId>` | Job progress | `job.title` |
| `#/proposals/<id>` | Review the change (diff, Approve) | `proposal.title` |
| `#/credits` | Credit baseline (reads `GET /api/budget`, saves with `POST /api/budget`) | `budget.title` |

- Every screen except the list has a visible Back button ("All agents", `console.back.agents`). The installed app has no browser Back (HIG).
- On a route change, focus moves to the new `<h1>` and `document.title` is set ("Chat with Wren · Agents · Beach Day"). The browser Back button works.
- Header on every console screen: **Back to the forecast** (`console.back.forecast`), the Account button (`auth.account.button`, opens the sheet from `auth-flows.md` with Sign out and Sign out everywhere). Footer: the usual three links and the Open-Meteo credit (`forecast-flows.md` §10).
- If the hash holds a job or proposal that is not the caller's or does not exist, the API answers `404 not_found` and the screen shows `console.error.not_found` with **All agents**.

## 3. Before the console: the gate

The page shell is static and public. What it shows depends only on what the server says (`docs/04` §5.2). Details and focus orders are in `auth-flows.md` §4.9.

| Server says | Shows | Copy |
|---|---|---|
| Checking | Skeleton and status | `auth.status.checking` |
| No session, or 401 after a refresh | **Signed out:** the sign-in view, inline, no Close button, with a "Back to the forecast" link | intro `auth.console.signInPrompt` |
| Session was there and now 401 | **Expired:** panel then the sign-in view | `auth.expired.title`, `auth.expired.body` |
| 403 `not_super_admin` | **Not allowed:** plain explanation, nothing else. Buttons **Back to the forecast** and **Sign out** | `auth.denied.title` ("You don't have access to Agents"), `auth.denied.body` ("{email} can't open this page. If that's a mistake, ask the project lead.") |
| 503 `auth_unavailable`, or offline | Only the unavailable message, nothing from the console | `auth.unavailable.title`, `.body`, `.console` |
| 500 `misconfigured` | Only `console.error.misconfigured` and **Try again** | |
| 200 | The agent list | |

Rules for "Not allowed": it says what is true, in plain words, and who can fix it. It never shows the role, the agent list, or any hint of what is behind the door. If the role is removed while the page is open, the next call returns 403 and this screen replaces the console (and a half-typed message is lost with it).

## 4. Agent list

```
+--------------------------------------+
| Agents                [Account]      |
| Chat with the agents and review the  |
| changes they propose.                |
| Find an agent  [____________]  13 agents
|                                      |
| Wren · ux-designer-apple-hig         |
| Model  claude-sonnet-5-5   Effort high
| [ Chat ]            v Details        |
| ------------------------------------ |
| Otto · agent-console-engineer ...    |
+--------------------------------------+
```

- One card per `AgentSummary`. `<h2>` = `persona` and `name` ("Wren · ux-designer-apple-hig"; if `persona` is null, only the name). Model line: `agent.model.label` and `modelId`. Effort when not null.
- Primary button **Chat** (`agent.chat`, accessible name `agent.chat.a11y` "Chat with Wren"), 44 px, starts `#/agents/<id>`.
- **Details** is a `<details>`: `description`, `agent.personality.label` and the `personality` text, `agent.skills.label` and the skills (or `agent.skills.none`), `agent.knowledge.label` and the files as a list of `title` and `path` (or `agent.knowledge.none`). Paths are text, not links.
- **Find an agent** (`agents.search.label`) filters by persona, name and description as the person types. The count (`agents.count.one|other`) is a polite status that updates. No matches: `agents.search.empty`.
- Order: the API order. Keyboard: the cards are a plain list; no roving focus.

| State | Shows | Announce |
|---|---|---|
| Loading | Skeleton cards, `agents.loading` | status |
| Loaded | Cards, count | none |
| Empty (`[]`) | `agents.empty.title`, `agents.empty.body` | none |
| Error (network, 5xx) | `agents.loadFailed.title`, `agents.loadFailed.body`, **Try again** | alert |
| 401, 403, 503, 500 | The gate screens in section 3 | alert |

## 5. Chat

```
+--------------------------------------+
| < All agents                         |
| Chat with Wren                       |
| Chat can't change code. Use the      |
| Propose a change button for that.    |
| [Propose a change]  [New conversation]|
|--------------------------------------|
| You                                  |
| How should the sign-in sheet look?   |
| Wren                                 |
| A single column. Google first...     |
|--------------------------------------|
| Message to Wren                      |
| [                                  ] |
| Up to 8,000 characters. Enter adds   |
| a new line.            [ Send ]      |
+--------------------------------------+
```

- The transcript is `role="log"` with `aria-live="off"`. Each message is an `<article>` with a hidden label (`chat.you.a11y` "You said", `chat.agent.a11y` "Wren said"). Visible speaker: `chat.you` or the persona.
- The message box is a `<textarea>` with a visible label `chat.composer.label`, the hint `chat.composer.hint` as `aria-describedby`, and a 44 px **Send** (`chat.send`). **Enter adds a new line** on every device (fewer accidental sends of a message that costs money). Paste always works.
- First visit to a chat: the read-only note `chat.readOnly` and the empty state `chat.empty.title` and `chat.empty.body`.
- **Propose a change** (`job.start`) opens the job sheet (section 6). **New conversation** (`chat.new`) clears the screen and sends `conversationId: null` next. The old conversation stays on the server, but this page can't list it (no route for that). A reload also starts a new conversation.

### 5.1 Streaming

| State | Trigger | Shows | Announce | Next |
|---|---|---|---|---|
| Idle | | Send enabled | none | Type |
| Empty send | Send with nothing typed | `job.error.empty`-style field error is **not** used: Send is `aria-disabled` while the box is empty | none | Type |
| Sending | Tap Send | Your message appears at once; the box clears and keeps focus; the agent's message appears empty with `aria-busy="true"`; Send becomes **Stop** | status `chat.replying` ("Wren is replying…") once | Wait |
| Streaming | `delta` events | Text grows in the agent's message. The page keeps the scroll at the bottom only if the person was already there | none during the stream | Stop, or wait |
| Done | `done` event | `aria-busy` off, Stop becomes Send, focus stays in the box | status `chat.replied` ("Wren replied.") **once, when the reply is complete** (WCAG 4.1.3; tokens are never announced) | Next message |
| Stopped | Tap **Stop** (`chat.stop`, name `chat.stop.a11y`) | The fetch is aborted; the text so far stays; the marker `chat.stopped` follows it | status `chat.stopped` | Next message |
| Length limit | `done` with `stopReason: "max_tokens"` | `chat.stop.max_tokens` and a **Continue** button (`chat.continue`) that sends "Continue" as the next message | status | Continue |
| Declined | `done` with `stopReason: "refusal"` | `chat.stop.refusal` under the message | status | Rephrase |
| Other end | `done` with `stopReason: "other"` | `chat.stop.other` | status | Try again |
| Busy | `error` event `agent_busy` | `console.stream.agent_busy` under the message; the text so far stays | alert | Try again |
| Failed | `error` event `agent_failed` | `console.stream.agent_failed` ("Your message wasn't saved"); your text is put back in the box | alert | Try again |
| Cut off | The connection drops with no `done` or `error` | `chat.cutOff`; **Try again** | alert | Try again |
| Offline | `navigator.onLine` false when sending | `console.error.offline`; the text stays in the box | alert | Connect |
| Rate limited | `429 rate_limited` or a platform 429 | `console.error.rate_limited`; the text stays in the box | alert | Wait a minute |
| Budget used up | `429 budget_exhausted` | `console.error.budget_exhausted`; the text stays | alert | Tomorrow |
| Too long or bad | `400 invalid_request` | Under the box: `console.error.invalid_request`; `aria-invalid`; focus goes to the box | field error | Shorten |
| Conversation gone | `404 not_found` | `console.error.not_found`; **New conversation** | alert | Start again |
| Session ended | `401 invalid_token`, `no_token` | The expired panel (`auth.expired.*`) over the chat; the unsent text stays in memory; signing in by email and password brings the chat back with it | alert | Sign in |
| Not allowed | `403 not_super_admin` | The gate screen (section 3) | alert | n/a |

Rules:
- **Stop and Send are the same button** in the same place. A stream lasts at most 60 s on the server; the person can always stop.
- **Retry puts the same text back**; nothing is lost when a send fails.
- Streaming respects `prefers-reduced-motion` (no smooth scroll).
- The access token is checked once at the start of a stream (docs/04 §3.1). If it expires mid-stream the stream still ends normally; the next send gets the 401.
- Replies are plain text. Long unbroken lines wrap (`overflow-wrap: anywhere`).

## 6. Propose a change (a job)

**Start.** The **Propose a change** button opens a sheet (`<dialog>`): heading `job.sheet.title`; a label `job.instruction.label` ("What should change?"); hint `job.instruction.hint` ("Say what you want and why. Up to 8,000 characters."); the notes `job.note` and `job.scope`; buttons **Start job** (`job.submit`) and **Cancel** (`console.cancel`). Focus goes to the heading on open, and returns to the button on close.

| State | Trigger | Shows | Next |
|---|---|---|---|
| Idle | Sheet opens | Form | Type |
| Field error | Empty instruction | `job.error.empty` under the field, `aria-invalid`, focus on the field | Fix |
| Sending | Valid submit | Button `aria-disabled`, text "Sending…" (`auth.status.sending`) | wait |
| Started | `202 {jobId}` | Sheet closes, route `#/jobs/<jobId>` | Watch |
| Too long, bad request | `400 invalid_request` | `console.error.invalid_request` under the field | Fix |
| Too many jobs | `429 rate_limited` | `console.error.rate_limited` in the sheet | Wait |
| Daily budget | `429 budget_exhausted` | `console.error.budget_exhausted` in the sheet | Tomorrow |
| Session, access, unavailable, misconfigured | 401, 403, 503, 500 | As in section 11 | |

**Progress** (`#/jobs/<jobId>`, polled every 2–3 s with `GET /api/jobs/{id}`):

```
Working on your change
Status: Working          Running for 2 min
Progress
- read src/score/score.ts
- read tests/unit/score/score.test.ts
- proposed 2 files
[ Cancel job ]
You can leave this page. Come back with the same web address to see progress.
```

- The state label is `job.state.<state>` for `queued`, `running`, `done`, `needs_continue`, `failed`, `cancelled`. The events list shows each `text` as plain text, oldest first. It is not a live region: the status label is. **Announce only changes of state**, never each new step (the list is a plain list the person can read when they want). `job.elapsed` is not announced.
- The poll stops when the state is final. After three failed polls: `job.pollFailed` as a status, and the poll goes on, slower (up to 10 s). The job keeps running on the server.
- **Cancel job** (`job.cancel`): sets the cancel flag; the button becomes `job.cancelling` and is `aria-disabled`; the state ends as `cancelled`.

| Final state | Shows | Buttons |
|---|---|---|
| `done` with `proposalId` | `job.done.one` or `job.done.other` (file count comes from the proposal), then a link to the review | **Review the change** (`job.review`) → `#/proposals/<id>` |
| `done`, `proposalId` null | `job.done.noProposal` | **Back to the agent** |
| `needs_continue` | `job.state.needs_continue` and `job.paused.body` | **Continue job** (`job.continue`): a new job with `continueJobId`, full guard, fresh identity (docs/04 §3.2 step 3) |
| `failed` | `job.error.<error>` for `agent_failed`, `budget_exhausted` or `proposal_invalid`; if `error` is null, `job.error.agent_failed` | **Propose a change** again |
| `cancelled` | `job.cancelled.body` | **Propose a change** again |

Focus: on a final state, focus stays where it is and the status announces it; the primary button for that state is the first Tab stop after the heading.

## 7. Review the change (the diff)

```
Review the change
Proposed by Wren   Waiting for your review   3 files   Diff ID 9f3a1c2e
What the agent says
  Tighten the offline message ...
Touches sensitive paths: none           (or: Flagged for a closer look ...)
Credits used this month (estimate): 45 of 300
Production deploys this month: 3
[Jump to the buttons]   [Expand all files] [Collapse all files]  [x] Wrap long lines

src/copy/en.json   Update   +2 −1       v
  (diff)
...
------------------------------------------------
Approving commits to main and starts a deploy of the live site.
A deploy uses 15 of 300 monthly Netlify credits.
[ Approve and deploy ]  [ Reject ]  [ Ask the agent to revise ]
```

- **Order:** heading, facts (agent, status, file count, short diff id), the agent's summary, the sensitive-paths line or the flag list, credit facts, the file list with controls, the diffs, then the buttons. The buttons are **after** the diffs on purpose: the lead reads before approving. There is no sticky action bar (it would cover focused lines, WCAG 2.4.11). A link `proposal.diff.jump` at the top moves focus to the buttons for people who have already read.
- **Flags** (`Proposal.redFlags`, kinds `storage`, `supabase`, `navigation`, `dynamic_code`, `new_script`, `external_host`, `safety_copy`, `runs_locally`; `runs_locally` is a change to `tests/**` or code that uses Node or other runtime APIs that run on developer machines or in CI): with none, the line `proposal.sensitive.none`. With some, the heading `proposal.flags.title` and a list of lines `proposal.flag.line` ("{flag} ({path})") where `{flag}` is `flag.<kind>`. Flags are information, not a block. They are named again in the Approve confirmation.
- **Credit facts** are not part of the `Proposal` shape today (section 13, Needs). When the page has them it shows `proposal.credits.line` and `proposal.deploys.line`. When the estimate is missing it shows `proposal.credits.unknown` ("Credit estimate unavailable. Approve will be refused."), because the server treats an unknown estimate as too low.
- **Deploy facts:** `proposal.deploy.hint` and `proposal.deploy.credits`. If every changed path is under `docs/` or `tests/` or ends in `.md`, Netlify's ignore rule skips the build (D-004), so the page shows `proposal.deploy.none` instead and the confirmation uses the no-deploy wording. This rule must match `netlify.toml` `[build] ignore` (Penny).
- **Each file** is a `<section>` with an `<h3>` (the path as text), the action as a text chip with an icon (`file.action.create|update|delete`), and the counts `proposal.diff.stats` ("+2 −1"). The diff sits in a `<details>`, open when it has 200 lines or fewer, closed otherwise. **Expand all files** and **Collapse all files** (`proposal.diff.expandAll`, `proposal.diff.collapseAll`) are buttons. With more than three files a "jump to file" list of links appears first.
- **The diff** is a table: old line number, new line number, marker (`+`, `−` or blank), text. Added and removed lines carry a **hidden text prefix** for screen readers (`proposal.diff.added.a11y`, `proposal.diff.removed.a11y`); unchanged lines carry none, to keep the noise down. Colour is the third cue, never the only one. Three unchanged lines are kept around each change; longer stretches collapse into one row `proposal.diff.skipped` ("12 unchanged lines hidden"). A created file is all added lines; a deleted file is all removed lines. A file with no visible change shows `proposal.diff.empty`.
- **Long lines:** the diff region scrolls sideways, is focusable (`tabindex="0"`, `role="region"`, name `proposal.diff.region.a11y`) and has a **Wrap long lines** checkbox (`proposal.diff.wrap`), on by default on narrow screens. Scrolling is never the only way to read a line.
- **Diff id:** `proposal.fingerprint` shows the first 8 characters of `diffHash`. Approve sends the full hash that this screen was drawn from. Reloading the proposal replaces both.

**Status banners** (`Proposal.status`), at the top, as text plus an icon:

| Status | Banner | What the page offers |
|---|---|---|
| `pending` | `proposal.status.pending` | The three buttons |
| `approving` | `proposal.status.approving` | Nothing; a Reload button (`proposal.reload`) |
| `approved`, `committed` | `proposal.status.committed` and section 9 | The commit link and the deploy state |
| `rejected` | `proposal.status.rejected` | Back to the agent |
| `stale` | `proposal.status.stale` and `console.error.proposal_stale` | **Ask the agent to revise** |
| `failed` | `proposal.status.failed` and `console.error.commit_failed` | **Reload this change**, then decide |

**Reject.** Opens a small confirmation (`proposal.reject.confirm.title`, `.body`, buttons **Reject** and **Cancel**), because the agent's work is discarded. The result `proposal.reject.done` is a status, and focus goes to the h1. The job and the proposal stay on the server; nothing is committed.

**Ask the agent to revise.** Opens a sheet: heading `proposal.revise.title`, label `proposal.revise.label`, button `proposal.revise.submit`. It starts a new job with `revisesProposalId`, then goes to `#/jobs/<newJobId>`. The old proposal stays as it is (proposals are immutable).

## 8. Approve

The most careful screen. Sequence:

```
[Approve and deploy] -> Confirmation dialog -> POST approve
   200 -> section 9
   401 reauth_required -> "Confirm it's you" dialog -> sign in -> Confirmation dialog opens again (the lead taps Approve again)
   401 mfa_required    -> two-step dialog       -> code     -> Confirmation dialog opens again (the lead taps Approve again)
   anything else       -> message in the dialog (section 11)
```

**Confirmation dialog** (`<dialog>` opened with `showModal()`): heading `proposal.approve.confirm.title` ("Approve this change?"). Focus goes to the heading, **not** to the Approve button, so a stray Enter does nothing. Body:
1. The sentence `proposal.approve.confirm.deploy` ("This commits the files below to main and starts a deploy of the live site.") or, for docs and tests only, `proposal.approve.confirm.noDeploy`.
2. **The files**, one per line: action (`file.action.*`) and path. Created, updated and deleted files are all named.
3. If there are flags, `proposal.flags.title` and the flag lines again.
4. `proposal.deploy.credits`, and the credit line when known.
5. When fewer than about 60 credits remain: `proposal.credits.low` and a **checkbox** `proposal.approve.confirm.lowCredits` ("I know credits are low and a deploy uses 15.") that must be ticked before the button works. This is the second confirmation from D-004.
6. `proposal.approve.confirm.undo` ("You can roll back in Netlify or propose a revert.").
Buttons: **Approve and deploy** (`proposal.approve`) and **Cancel** (`console.cancel`). Esc cancels.

| State | Trigger | Shows | Announce |
|---|---|---|---|
| Open | Tap Approve on the review screen | The dialog | focus on heading |
| Sending | Tap Approve in the dialog | Button text `proposal.approve.sending` ("Approving…"), `aria-disabled`, Cancel disabled | status |
| Re-auth | `401 reauth_required` | The dialog closes; the "Confirm it's you" dialog opens (`auth.reauth.title`, `auth.reauth.body`, the sign-in view, Cancel). After sign-in the confirmation opens again | focus on heading |
| Two-step | `401 mfa_required` | `auth.mfa.title`, `auth.mfa.body`, code field, **Confirm code**, Cancel; or `auth.mfa.notSetUp.*` if no authenticator is set up. After it passes the confirmation opens again | focus on heading |
| Refused | Any other code | The dialog stays open with the message from section 11 in a `role="alert"` region above the buttons | alert |
| Unknown | The request fails with no answer (timeout, connection lost) | `commit.unknown.title`, `commit.unknown.body`, button **Reload this change** (`commit.unknown`'s `proposal.reload`) | alert |

**Approve is never retried automatically**, not after a re-sign-in, not after a refresh of the session and not after an unknown result. The lead always taps it again. After an unknown result, the page reloads the proposal first, because the commit may have happened (the status will say `committed`).

When the dialog shows a refusal that needs a new look at the change (`proposal_changed`, `not_pending`, `proposal_invalid`, `proposal_stale`), its only primary action is **Reload this change** or **Ask the agent to revise**; Approve is not offered until the screen has been reloaded and the new diff shown.

## 9. After Approve

Success (`ApproveResult` or a `committed` proposal):

```
Committed to main
View commit 3f9c2ab on GitHub          (link, new tab)
Netlify is redeploying the site…
This usually takes a few minutes.
```

| State | Trigger | Shows | Announce |
|---|---|---|---|
| Committed | `200 {status: "committed", commitSha, commitUrl}` | Dialog closes; the review screen shows `commit.title` and the link `commit.link` to `commitUrl` ("View commit 3f9c2ab on GitHub", first 7 characters of the SHA, opens in a new tab with the usual accessible name from `link.external.a11y`) | status `commit.title` |
| Deploying | Right after | `commit.deploying` and `commit.deploying.hint`. The page polls `/version.json` (no-store) about every 5 s until its `COMMIT_REF` equals `commitSha` | status once |
| Live | Version matches | `commit.live` ("Live: this change is now on the site.") | status |
| Slow | No match after 10 min | `commit.slow` | status |
| No deploy | Docs and tests only | `commit.noDeploy` instead of the three rows above; no polling | status |
| Next steps | Always | `commit.rollback`, and the button **Propose a revert** (`commit.revert`) | none |

The deploy state is also what a reload shows for a `committed` proposal. Installed copies of the forecast app then show the update toast (`forecast-flows.md` §9).
**Propose a revert** starts the same flow with a proposal that restores the earlier content (docs/04 §4). Its route is not in the API yet (section 13).

## 10. Accessibility notes (WCAG 2.2 AA)

| Criterion | How |
|---|---|
| 1.3.1, 2.4.6 | `<h1>` per screen, `<h2>` per card or section, `<h3>` per file |
| 1.4.1 | Added and removed lines: marker, hidden prefix and colour. Statuses: text and icon |
| 1.4.3, 1.4.11 | Sable checks the diff colours in light, dark and high contrast |
| 1.4.10 | Reflow at 320 px: the diff region scrolls on its own and has the wrap toggle. Cards stack |
| 2.1.1 | Every control by keyboard; the diff regions are focusable |
| 2.4.3, 2.4.11 | No sticky bars; dialogs trap focus and return it |
| 2.5.7, 2.5.8 | No drag. Targets at least 44 × 44 px |
| 3.3.1, 3.3.3 | Field errors under the field with `aria-describedby`; refusal messages say what to do |
| 4.1.3 | Statuses: reply done, job state change, count of agents, deploy state. Alerts: refusals, failed polls that need action. Never every token or every step |

Dialogs: Approve confirmation, Reject confirmation, Revise, Propose a change, re-auth, two-step. Each has `aria-labelledby`, a heading to focus, Esc to close (except while "Approving…"), and returns focus to the button that opened it.

## 11. Error map: every code to a message

Source of the codes: `src/types/console.ts` `API_ERROR_STATUS` (23 codes). Each has a copy key `console.error.<code>`. The "Shows" column says where the message goes. Where a code has its own designed screen, the key still exists as a plain-text fallback for places that can't show the screen.

| Code | HTTP | Where it can arrive | Shows | Action |
|---|---|---|---|---|
| `credentials_in_url` | 400 | any | `console.error.credentials_in_url` in an alert | Reload |
| `invalid_request` | 400 | chat, job form, revise form, reject | `console.error.invalid_request` under the field (or in the dialog) | Fix and send again |
| `no_token` | 401 | any | Signed out: the sign-in view; if the person had been signed in: `auth.expired.*`. Fallback text `console.error.no_token` | Sign in |
| `invalid_token` | 401 | any | `auth.expired.*`; fallback `console.error.invalid_token`. At Approve the proposal stays pending and Approve is **not** retried | Sign in, then decide again |
| `reauth_required` | 401 | Approve | The "Confirm it's you" dialog (`auth.reauth.*`); fallback `console.error.reauth_required` | Sign in again |
| `mfa_required` | 401 | Approve | The two-step dialog (`auth.mfa.*`); fallback `console.error.mfa_required` | Enter the code |
| `cross_site` | 403 | POST routes | `console.error.cross_site` in an alert | Reload |
| `job_mac_not_accepted` | 403 | any | `console.error.job_mac_not_accepted` in an alert | Reload |
| `not_super_admin` | 403 | any | The not-allowed screen (`auth.denied.*`); fallback `console.error.not_super_admin` | Back to the forecast, Sign out |
| `not_production` | 403 | Approve | `console.error.not_production` in the dialog | None here: use the live site |
| `commits_disabled` | 403 | Approve | `console.error.commits_disabled` and `console.error.commits_disabled.hint` in the dialog | None: the lead turns commits on after the security gate |
| `not_found` | 404 | chat, job, proposal | `console.error.not_found` | All agents, or New conversation |
| `method_not_allowed` | 405 | any | `console.error.method_not_allowed` in an alert | Reload |
| `credit_budget_low` | 409 | Approve | `console.error.credit_budget_low` in the dialog | Wait for credits, or batch changes |
| `not_pending` | 409 | Approve, Reject | `console.error.not_pending` and **Reload this change** | Reload |
| `proposal_changed` | 409 | Approve | `console.error.proposal_changed` and **Reload this change**; after reload the new diff and hash show and the lead reviews again | Reload, review |
| `proposal_stale` | 409 | Approve (after the claim) | `console.error.proposal_stale`; status `stale` | **Ask the agent to revise** |
| `proposal_invalid` | 422 | Approve | `console.error.proposal_invalid` in the dialog | **Ask the agent to revise** |
| `rate_limited` | 429 | chat, jobs, proposals; also Netlify's platform 429 with no body | `console.error.rate_limited`; text kept | Wait a minute |
| `budget_exhausted` | 429 | chat, jobs | `console.error.budget_exhausted`; text kept | Tomorrow |
| `misconfigured` | 500 | any | The page-level message `console.error.misconfigured`. Never names a variable | Tell the lead (the lead is usually the reader) |
| `commit_failed` | 502 | Approve (after the claim) | `console.error.commit_failed`; status `failed` | Reload, check GitHub |
| `auth_unavailable` | 503 | any | Gate: `auth.unavailable.*`. At Approve: `console.error.auth_unavailable` in the dialog | Try again later |

Other failures, which have no code in the body:

| Case | Shows |
|---|---|
| Browser offline (`navigator.onLine` false) | `console.error.offline`; text kept |
| `fetch` throws while online | `console.error.network` |
| 502 or 504 from the platform with no JSON body, a timeout | `console.error.server` |
| A body that is not `{"error": <known code>}` | `console.error.unknown` |
| Stream `error` event | `agent_busy` → `console.stream.agent_busy`; `agent_failed` → `console.stream.agent_failed` |
| Stream `done` with `stopReason` `max_tokens`, `refusal` or `other` | `chat.stop.max_tokens`, `chat.stop.refusal`, `chat.stop.other` |
| Job `failed` with `error` | `job.error.agent_failed`, `job.error.budget_exhausted`, `job.error.proposal_invalid` |
| Proposal status | `proposal.status.<status>` |

The words **"Nothing was changed"** appear only with: `commits_disabled`, `credit_budget_low` (pre-claim refusals), `auth_unavailable` at Approve (refused at check #7, before the claim), and job failures (a job never commits). They never appear with `commit_failed`, an unknown result or a network failure, because the commit may or may not exist.
A refusal never echoes server text. Every message is from the deck.

## 12. Acceptance criteria (for Tess)

- **AC-C1** Given a signed-out visitor, then `/console/` shows only the sign-in view and no agent name. Given a signed-in `user`, then only `auth.denied.title` and its body show.
- **AC-C2** Given `/api/agents` answers `[]`, then `agents.empty.title` shows. Given a network error, then `agents.loadFailed.title` and **Try again** show.
- **AC-C3** Given a streaming reply, then the screen reader hears nothing during the stream and "{name} replied." once at the end. Stop aborts the request and keeps the text with "Stopped."
- **AC-C4** Given each stream `error` code and each `stopReason`, then its message from section 11 shows and the unsent text is not lost.
- **AC-C5** Given a job, then the state label changes are announced and the individual steps are not. A reload on `#/jobs/<id>` shows the same job.
- **AC-C6** Given `needs_continue`, then **Continue job** posts a new job with `continueJobId`.
- **AC-C7** Given a proposal with a created, an updated and a deleted file, then each shows its action, added lines carry the hidden text "Added line" and removed lines "Removed line", and a script tag in the content shows as text.
- **AC-C8** Given Approve, then the confirmation names every file and every flag, focus starts on the heading, and Esc cancels. With low credits the button stays off until the checkbox is ticked.
- **AC-C9** Given each of the 23 codes (a table-driven test over `API_ERROR_STATUS`), then a message from `console.error.<code>` exists and is shown in the place named in section 11, and no raw server text is rendered.
- **AC-C10** Given `reauth_required`, then the sign-in dialog opens, and after sign-in the confirmation opens again and **no second Approve request is sent** until the lead taps it.
- **AC-C11** Given `proposal_changed`, then the diff is reloaded with the new Diff ID and Approve needs a fresh tap. The proposal stays pending.
- **AC-C12** Given a committed proposal, then the commit link points at `commitUrl`, the deploy state shows, and `/version.json` is polled until it matches (or the docs-only message shows with no polling).
- **AC-C13** Every console string comes from `console.en.json` or `auth.en.json`; the lint exits 0; no string says "safe".
- **AC-C14** At 320 px and 200 % text, no screen scrolls sideways except inside a diff region, which also offers wrapping.

## 13. Needs and open items

- **Otto, credit facts:** the review and Approve screens read `GET /api/budget` (`BudgetStatus`; `estimateLeft` null means unknown, shown as `proposal.credits.unknown`). Done on the types side; please confirm the page reads it.
- **Credits screen (`#/credits`, new 2026-12-15, Ward F-08):** shows `budget.estimate`, `budget.since` and the state line (`budget.state.<ok|confirm|refuse|unknown>`), and one number field `budget.field.label` (integer 0 to 300, `inputmode="numeric"`, hint `budget.field.hint`) with **Save** (`budget.action.save`). Saving needs a sign-in less than 10 minutes old (the approve-level guard): on `reauth_required` use the usual re-auth sheet, then retry. Success: `budget.saved`. Bad number: `budget.error.range`, tied to the field. Link to it from the Approve dialog when the state is `unknown` (`budget.link`) and from the agent list header. Otto: please confirm the route name or give me yours.
- **Otto, resuming work:** the hash routes assume `GET /api/jobs/{id}` and `GET /api/proposals/{id}` work for the caller's own items after a reload. No list route exists, so a lost job id means a lost job. A `GET /api/jobs` (the caller's recent jobs) would fix that; Ward decides if it is fine.
- **Otto, Continue and Revise payloads:** this design sends `instruction: "Continue"` with `continueJobId`, and the feedback text as `instruction` with `revisesProposalId` (`JobRequest`). Confirm.
- **Otto, revert:** "Propose a revert" needs a route. Until then the button can be left out.
- **Otto, `commitUrl`:** the design uses `ApproveResult.commitUrl` as the link and never builds a GitHub address itself.
- **Penny:** the "docs and tests only means no deploy" rule must be the same list as `[build] ignore`, and `/version.json` must carry `COMMIT_REF`.
- **Ward:** URL hashes with job and proposal ids (not credentials) and no markdown rendering of agent text.
- **Sable:** visuals for the diff table, flag chips, state chips, the status banners and the dialogs.
- Spanish for the console is not planned; the keys are ready.

## Sources

- Apple HIG: Alerts <https://developer.apple.com/design/human-interface-guidelines/alerts> ("when people take an uncommon destructive action that they can't undo, it's important to display an alert"), Sheets <https://developer.apple.com/design/human-interface-guidelines/sheets>, Feedback and Loading (notes in `knowledge/ux-designer-apple-hig/docs/`)
- WCAG 2.2: Status messages <https://www.w3.org/WAI/WCAG22/Understanding/status-messages>, Focus not obscured <https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum>, Use of colour <https://www.w3.org/WAI/WCAG22/Understanding/use-of-color>, Error identification <https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html>
- Project docs: `docs/04-agent-console.md` §3–§5, `docs/security/console-rules.md` §1–§2 and §7, `docs/architecture/auth.md` §2, `docs/design/ux/auth-flows.md` §4.7–§4.9, `src/types/console.ts`, `docs/decisions.md` D-003, D-004, D-007.
