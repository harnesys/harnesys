---
title: "Threads and chat"
order: 2
description: "Creating threads, using the chat composer and attachments, queueing messages, quoting and members, feed detail modes, and the thread lifecycle."
---

## Creating a thread

Open the **New chat** dialog from the desk home card **New thread** or the Threads section menu **New chat**. A thread's **New prompt** action opens the prompt editor instead. The dialog's description says: "Choose a person or agent, or select several to start a group."

- **One person** — creates or opens a direct message. Direct messages are private to the two of you and keep their two members; membership cannot change.
- **One agent** — **Open chat** reopens your latest chat with that agent. **Start new chat** creates a fresh chat thread with that agent.
- **Several actors** — creates a group, with an optional **Group name** field (max 120 characters). Groups are shared with the organization by default; an owner (or a member with `member.manage`) can make the group private later in Thread settings. A group requires at least two actors.

Picker entries are active actors in the organization; the list excludes your own actor. A chat thread has one person and one agent; a group can hold any mix of people and agents.

Other thread kinds are created by their own flows:

- **Issue threads** are created by board rules and issue dispatch with exactly one runtime agent, linked to an issue.
- **Workflow step threads** are internal, read-only transcripts; they are hidden from the desk, Inbox, search, and pickers.
- **Subagent threads** are read-only spawned-child views.
- **Automation- and eval-origin threads** are marked with **Automation** or **Eval** badges.

Chat threads start with the title **New chat**; the first message derives a title from visible message text (Markdown link labels are used and hidden prompts stripped). Text longer than 48 characters is cut to 47 characters plus `...`. All threads can be renamed from Thread settings; titles are limited to 120 characters.

The thread tab header shows the agent avatar or thread icon, title, status badge, and a subtitle with the issue code (if any), member/agent information, entry count, and last update. Its menu has **Thread settings**, **Agent config**, **New prompt**, **Improve skill…** (on non-read-only threads with an agent), **Copy link**, **Refresh**, **Archive thread** / **Restore thread**, **Mute conversation** / **Unmute conversation**, **Feedback in context**, and **Delete thread…** when available. **Improve skill…** (also available as the **Teach** ✨ action on an agent message) picks an organization skill, sends a message asking the thread agent to read the current skill and call `skills` `action: "propose_update"` using this conversation, and leaves the resulting diff for approval in Inbox. A magnifier button opens in-thread message search; see [Search](/desk/search/). When the thread is targeted by automations, a trigger icon button between search and the menu opens the automation page, or lists the linked automations when several target the thread. Workflow step threads show a workflow icon button in the same place that opens the workflow run page.

## Composer and attachments

The chat composer sits below the transcript. Its placeholder reflects state: "Message <agent>…", "Message the group or @mention a member…", "Agent is running — your message will be queued…", "Answer the prompt above…", "Allow or deny the tool above…", "Waiting for your answer…", or "Waiting for your decision on the capability change…". The send button changes to a **Stop** button while streaming; `Enter` sends and `Shift+Enter` inserts a newline. Drafts are kept per thread in memory.

Controls on the composer:

- **Attach** (plus button) offers **Image**, **Audio**, **Video**, and **File** when the model accepts those input modalities. Text-like files are always allowed; media kinds follow the model's input modalities. Files are uploaded when the message is sent.
- **Prompts** (scroll button) opens the prompt picker for the organization and agent; selecting a prompt inserts its text. `/prompt` in the composer does the same, and prompts can be created or edited from the picker when you have permission.
- **Skills** (zap button, next to Prompts) opens the skill picker and attaches the chosen skill to the message; `/skills` in the composer does the same. Organization skills in the picker show a pencil to edit them without leaving the chat. The picker footer has **New skill** for the skill editor and **Create skill** to ask the thread agent to create a skill from recent completed work.
- **Mode** selector shows **Default** (agent permission base) plus the agent's modes. Changing the mode updates the thread's `runMode`, so the thread remembers it. The mode picker is hidden in the assistant chat.
- **Model / prompt context** is reflected in the context ring; see [Transcript and run details](/desk/transcript/).
- **Auto-read replies** toggles reading replies aloud for the current organization using the voice configured in Settings → Chat.
- **Voice input** records from the microphone when a transcription source is configured; click to start/stop or hold to record, `Escape` cancels, and the transcribed text is inserted.
- **Context ring** shows token usage and opens the context usage card with compaction thresholds, breakdown, tool counts, last step, run/thread/subagent rollups, and a link to model requests.
- **Thread binding bar** chooses the execution profile and workspace/worktree, shows the current branch as a read-only label (Git actions live in the sidebar Git section), and displays lock reasons. Binding is locked while a run is active or when an issue worktree is attached.

Keyboard hints below the composer show `Shift+Enter newline`, `/ commands`, and `# attachments`. Slash commands are:

| Command | Behavior |
| --- | --- |
| `/compact` | Compacts this thread window now. Reports reasons if it cannot, such as a running/parked run, empty history, protected tail, hook block, output-reserve exhaustion, an open failure breaker or rapid-refill guard, or a compaction already in progress. |
| `/prompt` | Opens the prompt picker to insert an editor prompt. |
| `/skills` | Same as the **Skills** button: opens the skill picker to attach a skill to the message. Organization skills in the picker show a pencil to edit them without leaving the chat. |
| `/improve-skill` | Opens the organization skill picker; picking a skill sends the same improve-skill request as **Improve skill…**, and the picker rows also offer a pencil to edit the skill inline. |
| `/create-skill` | Sends a message asking the thread agent to review the latest successfully completed task, reflect on what worked and what was wasted, check for an existing related skill, and create a new organization skill (or propose an update when a matching skill exists). |
| `/workflow` | Opens the workflow run picker and starts a workflow run with arguments; shows a toast with an **Open run** action. |

Mentions use `@` and list members of the current thread (users and agents), up to 8 suggestions; typing a member's handle inserts a mention chip. Mentioned actors are sent as `mentionedActorIds` (max 20); mentioned user actors are notified, and mentioned agents are addressed for responder routing unless the thread's **Ignore @mentions** policy is on.

Attachments:

- Use the attach menu, drag and drop files or folders onto the composer, or paste files/screenshots. Dropping folders collects up to 200 files with path prefixes; dropping directories can insert file links instead when the prompt offers that.
- Pasting long plain text (1,024 characters or more) becomes a text attachment named `Pasted text.txt` (or `Pasted text 2.txt`, etc.).
- Dropped files prompt **Link** (inserts file references into the message) or **Attach** (uploads them) when both make sense.
- Uploaded attachments are capped at 20 MB each and 0 bytes are rejected. Uploaded files are listed in the uploaded attachment record and referenced in the message Markdown via `thread-attachment:` links, which render as clickable file chips in the transcript.
- `#` opens the file suggestion menu from pending uploads, previous thread attachments, and files in the agent's shared sources.

Submission is optimistic: the user message appears immediately, then reconciles with the server's `threadSeq`. If the active run already exists or the server replies with a conflict, the message is queued instead (see below); duplicate sends with the same `clientEventId` are stored once.

## Message queue

A thread runs one root run at a time. While a run is active, sending another message puts it in the thread queue rather than starting a second run:

- The composer shows **N queued message(s)** above the input, with a preview of each queued message (wake-event messages are summarized as "Kind · Source · Status — Title/Body").
- Each queued row has **Send now** and a remove button (X).
- **Send now** asks the server to drain the thread queue. If the agent is still busy, the message stays queued and a toast explains "Agent is busy — The message stays queued and will be sent as soon as the run finishes." If the thread has a pending ask, the request returns 409 with `pending_ask`.
- Removing a queued message deletes only that queue item (`404 QUEUE_ITEM_NOT_FOUND` if it was already delivered).
- Queue entries store text, attachments, quote, mention ids, origin, and client event id. When a run reaches a terminal state, the runtime drains the queue and starts the next queued message as a new run.
- Queueing a message is rejected in group threads ("steering is not available in group threads") with the validation error; the queue API also refuses closed-issue threads.
- The queue is server-backed (`GET/POST /threads/:threadId/queue`, `DELETE /threads/:threadId/queue/:itemId`, `POST /threads/:threadId/queue/:itemId/deliver`) and synchronized by client event id; a delivered user event removes its queued item.

Messages that target no responder (for example a group message with no mention and no auto-reply agent) are stored with status `stored` and reason `no_responder` rather than starting a run. Closed issues reject message sends and queue operations with a validation error until the issue is reopened.

## Quotes and members

### Quotes

- Use the **Reply** action on any message to quote it. The composer shows a **ReplyPreview** with the quoted author and text; cancel clears it, and a failed send restores it.
- A quote stores the referenced `threadSeq`, author name (up to 120 characters), and text (up to 2,000 characters in the contract; the composer truncates its quote text to 400 characters with an ellipsis). Quoting an agent reply uses the last answer in the run and the agent's name.
- Quotes render as a block on the new message. Clicking the block jumps to the quoted message, loading an around-message history page if the target is outside the loaded window, and briefly highlights it.
- Quotes on user messages are carried in the run input, and a reply quoting an agent counts as addressing that agent when resolving group responders.

### Members and settings

The **Members** list in Thread settings shows members with their role badge (**Owner** or **Member**), actor kind, and a **You** / **Muted** marker. Owners or members with `member.manage` can:

- Add members from active organization actors. A chat thread holds one person and one agent, so the picker only offers a missing slot and hides once both are present; direct messages cannot change membership.
- Change a member's role between **Owner** and **Member**.
- Remove another member (not themselves).
- Remove integration participants (participants show their provider instead of a role).

Other conversation settings in Thread settings:

- **Title** — edit and save; max 120 characters.
- **Appearance** (groups only) — channel icon and color.
- **Share with org** (chat/group, managers only) — when on, anyone in the org can read the thread; when off (`members` visibility), only members can. Direct messages and private chats default to `members`; groups default to `org`.
- **Context files** — files injected into the system prompt of every run, earlier entries winning on conflict. Defaults to `AGENTS.md` until edited; up to 20 files; paths are relative to the run root, absolute paths inside the run root are rewritten relative, `..` is rejected, toggle inclusion per file, reorder with up/down, remove, or add via the folder browser. Injecting an empty list opts out of the default.
- **History** — **Full history**, **This run only**, or **Last N runs** (default 10 for `Last N runs`). Defaults by kind: full history for chat/issue/subagent, last 10 runs for groups, this run only for workflow steps. The field explains that history is prior history seeded into each run.
- **History anchor** — shows "Starts at an anchored message in the feed" when set, with a clear button; otherwise explains that pinning a message in the feed starts history from that run. Setting an anchor disables the History mode until cleared.
- **Responder mode** — **Agent answers every message** (`auto`) or **Only on @mentions** (`mention`). Groups default to mention; other threads default to auto.
- **Feedback in context** — whether likes and dislikes on agent replies are shown to the agent once on its next turn (on by default).
- **Auto-reply agent** (group with agent members) — choose **None — every agent decides** or one agent. The field description says "Gets messages without a mention." On the main send path, the engine consults this agent only when **Responder mode** is **Agent answers every message** (`auto`); in **Only on @mentions** (`mention`) mode an unaddressed message does not start a run.
- **Ignore @mentions** (group with agent members) — "Every agent gets every message." Setting it (`mentionGating: true`) ignores text `@handle` mentions, explicit mention chips, and quoted-agent addressing for routing, so every agent member is addressed; the queued-message target resolution applies the same policy.
- **Mute conversation** — no unread badges or toasts; direct mentions still notify.
- **Download thread diagnostics** — downloads the thread export zip.
- **Archive thread** / **Restore thread** and **Leave conversation** / **Delete thread** (or **Delete Group**).

Group message routing: in group threads, explicit mention chips, text `@handle` mentions, and quoting an agent determine the responding agents; with **Ignore @mentions** on, every agent member responds instead. If nobody is addressed and responder mode is `auto`, the auto-reply agent is used when set; if no responder resolves (including the default `mention` mode) the message is stored without starting a run. A group message is stored once and queues runs for each resolved agent, executed one at a time.

## Feed detail and live scrolling

The chat feed does not have a separate "follow mode" switch. The equivalent controls are:

- **Feed detail** in Settings → Chat:
  - **Manual** (default) — activity blocks open only when clicked.
  - **Quiet** — follows the active block, opening live thinking/tools as they run, then collapsing them when no longer live.
  - **Full** — keeps everything open by default.
- **Tool display** per tool name in Settings → Chat: **Hidden** removes the call from the transcript, **Preview** keeps the compact line with **More**, and **More** opens full output by default. Unlisted tools use Preview. The durable journal still records every event; these modes only change what the transcript shows.
- **Always show message actions** — show copy, reply, speak, and branch controls under thread messages at all times instead of on hover.
- **Auto-scroll** — while streaming, the transcript sticks to the end if you are already there. Scrolling up shows a floating down button with an unseen update count; clicking it scrolls back to the end. A **new since last visit** separator marks where you left off before the current visit, and the transcript marks the thread read when you are at the end.
- **Load earlier messages** — older runs load on demand; the view renders 12 runs at a time. The composer can also jump to a specific message via quote links, `?aroundThreadSeq=<n>`, or `?aroundRunId=<id>` (used by automation run history to open the triggering message with a brief highlight).
- **Auto-read replies** — optionally reads new agent replies aloud using the configured voice source after the run finishes.

## Thread lifecycle

Threads move through these states and actions:

- **Active** — shown in the Threads sidebar and openable as a tab. Unread state is tracked per user actor; opening the thread at the end marks it read.
- **Running / waiting** — indicated by the header status badge (`Running`, `Queued`, `Waiting`, `Error`, `Idle`) and by activity dots on tabs and sidebar rows. A parked run shows **Waiting** and a HITL prompt card. When the event stream reconnects, active and open threads are reconciled against the server, and a late summary for a run that already sent its terminal event does not re-arm the running state.
- **Muted** — per-thread, per-user; suppresses unread badges and most toasts; direct mentions still notify.
- **Archived** — archived threads are removed from active lists and appear in the Archived view of the thread list and Inbox; restore returns them. Archiving is distinct from deleting.
- **Forked / branched** — **Branch from here** on a message creates a child thread with `parentThreadId` and `forkAt`; child threads show **Forked from here** with **Open parent** at the top and inherit parent history up to the fork point (the parent journal shows a branch-point badge linking to children). Forking group threads is not supported.
- **Left** — **Leave conversation** removes you from a conversation/group (owners cannot leave when they are the last owner; direct messages have no leave action) and closes its tabs.
- **Deleted** — **Delete thread…** is available for chat, group, and issue threads. The confirmation states that messages and history are permanently deleted. If the thread is linked to an issue or targeted by automations, the dialog offers optional checkboxes to also delete the linked issue (and other threads linked to it) or delete those automations; otherwise targeted automations are paused and can be retargeted later.
- **Visibility** — chats and groups can switch between `org` and `members`; direct messages always stay member-only. Org visibility lets any organization member with `desk.read` read the thread; posting still requires `desk.write`, so a non-member with `desk.write` can post to an org-visible thread.
- **Read-only** — workflow step threads are read-only and hidden from normal lists; their composer says "Workflow step transcript is read-only." Subagent threads render a read-only subagent view in the inspector/tab.
- **Agent unavailable** — if an agent is departed or deleted, the thread remains readable, the composer is replaced by a notice ("This agent is no longer available. Thread history is read-only; you can still archive or delete this thread from the thread menu."), and the thread can still be archived or deleted.
- **Workspace binding** — threads carry `runProfileId` and `workspaceRef`; binding changes are rejected while a run is active, and issue worktrees lock the workspace. Binding is described in [Execution and placement](/agents/execution/).

For the underlying semantics of runs, message storage, approval interrupts, and queueing, continue with [Threads and runs](/threads/) and [Messages and queue](/threads/messages/).
