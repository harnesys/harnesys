---
title: "Transcript and run details"
order: 3
description: "How the chat transcript renders messages, tool calls, run statistics and context usage, detail modes, interactive question cards, and live streaming."
---

## Messages

Conversation threads use the transcript panel above the composer. A thread is rendered as runs, and each run contains a user segment, assistant segments, and activity.

**User messages** render in a bubble aligned by the message side, with an author label (**You** or the member's name), timestamp in the organization time zone, Markdown body, mention chips and `thread-attachment:` file chips, optional quoted reply block, and attachments. Mode/skill directive tags in the message are rendered as badges and stripped from the visible text; hidden prompt-only events are not shown. The message actions are:

- **Copy** — copies the raw text with attachment links stripped.
- **Reply** — starts a quoted reply in the composer.
- **Set history anchor** / **Remove history anchor** — pins the message as the start of seeded run history. An anchored user message shows a ring and anchor badge; Thread settings shows the anchor state and offers a clear button.
- **Save as prompt** — opens the prompt editor prefilled with the message text and scoped to the selected agent.
- **Edit** — turns the message into an inline editor with **Cancel** and **Save & retry** (Escape cancels; `Ctrl/Cmd+Enter` saves). Saving deletes the old message and sends the edited text.
- **Branch from here** — creates a child thread forked at the run.
- **Retry** — reloads the user message: deletes it and resends the same text, attachments, skills, and quote.
- **Delete** — removes the message. Deleting a user event **truncates the thread from that message onward** on the server; later events in that thread are removed. Deleting an error event removes only that error.

User messages cannot be rated; likes and dislikes apply to agent replies only (the ratings API rejects user events).

Actions appear on hover/focus, on mobile, or always when **Always show message actions** is enabled in Settings → Chat (shows at reduced opacity on desktop). Inherited fork events do not show message actions.

**Assistant messages** show an agent heading (avatar, agent name, and time) at the start of a turn. The body contains Markdown text, activity lines, compaction cards, handoff lines, memory lines, and placement/system notices. The turn footer appears when there are attachments or answer actions:

- **Copy** the answer text (without attachment links).
- **Like** / **Dislike** the answer's last `threadSeq` — saves a rating; clicking the active rating again clears it. Ratings are optimistic and persisted through the thread message ratings API. When the thread's **Message feedback in context** policy is enabled, ratings are shown to the agent once on its next turn.
- **Reply** with a quote of the answer; the quoted author is the agent name.
- **Save as prompt** — opens the prompt editor with the answer as the initial description.
- **Teach** (✨) — opens the skill picker and sends a message asking the agent to propose a skill update from this conversation; the diff waits for approval in Inbox.
- **Speak** — reads the answer aloud when a read-aloud voice source is configured.
- **Branch from here** — branches the thread at this run and opens the new thread.
- A **branch-point badge** appears when other threads are forked from this run; clicking opens the first branch and the tooltip lists all branch titles.
- **Run attachments** — files, images, and linked artifacts produced by tools are collected under the answer; clicking opens the file, attachment, or preview.
- Failed runs show an error notice with **Retry** and, when the error event can be deleted, **Delete**.

User message layout notes: direct one-to-one conversations place messages on their natural sides; the thread's event source determines alignment. The transcript deduplicates repeated attachments and persists across tab switches while the tab remains open.

## Tool calls

Tool calls render as activity lines on the activity rail under the assistant run. Each line has:

- An icon and caption derived from the tool name and input (for example terminal, file, search, web, edit, question), plus a hint line and metadata badges such as `exit 0`, exit codes, HTTP status, or map counts (`N ok`, `N failed`, `running`).
- An **input** button when raw input is available; it opens a dialog showing the tool name and raw input parameters.
- A **More** / **Less** toggle to expand or collapse the output. Output rendering depends on the tool result:
  - File edits render as diffs, with batch diffs grouped by path and failed items shown separately.
  - File reads render syntax-highlighted code with a copy action.
  - Directory/glob/grep tools render entry lists or grep matches.
  - Terminal tools render stdout and stderr separately in monospace; output longer than 100 lines is truncated with "… truncated". Collapsed lines show the first stdout/stderr line as a tail.
  - HTTP tools render status and a formatted JSON body when applicable.
  - Unknown tools render generic text.
- Truncated tool events are fetched on demand when the line is expanded so the full output can be shown.

Tool calls waiting for confirmation show a `confirm` badge; tool groups that include maps show overall running/ok/failed badges and the map items inline. Image and file artifacts produced by tools render as attachment tiles both in the line and in the run footer.

Activity grouping includes:

- **Thought** — model reasoning with approximate token count (`~N tok`) and duration; live reasoning shows a truncated tail preview while streaming. Content opens in an expandable scroll area.
- **Spawn line** — a subagent entry with the child agent name, task preview or hint, running elapsed time, idle warning after 90 seconds without activity, completed status, step and token badges (including quota when present), per-tool stats (`N ok · N failed · running`), a preview of the child report, and an **open** action that opens the subagent tab. In subagent tabs, the dock shows task, read-only status, steps/tokens/duration, context ring, and stop/retry controls.
- **Map** — map progress with per-item statuses and badges.
- **Hook**, **Source**, and **File** entries appear as their own activity lines with concise labels and hints.
- **Content guard** — each screened item renders a guard line with an action label (**Content quarantined**, **Content blocked**, **Content flagged**, or **Content guard**) and a compact hint (verdict label, source, and confidence; or skip reason and source). Expanding it opens a details card with status, verdict, threshold, and dry-run badges; the source (seam, tool, origin), finding id, and screened length; a plain-language explanation of the verdict, skip reason, or dry-run planned action; the redacted evaluated content (first 1,500 characters, with a truncation note); and heuristic hits with rule id, label, line, and matched text (or signal badges, or "No heuristic rule matched."). The line defaults open according to the **Feed detail** mode (open in Full, live-only in Quiet, closed in Manual), and **More** / **Less** toggles it manually.
- **Handoff** — shows the target agent name.
- **Memory** — shows memory consolidation counts or reflection/supersede notices; fact changes list "New" and "Refreshed" facts.
- **Ask** — a pending or answered question line.

Tool visibility and default expansion are controlled by the per-tool **Tool display** rules in Settings → Chat (**Hidden**, **Preview**, **More**) and the feed detail mode. Hidden tools are removed from the activity list; Preview keeps the compact line with **More**; More opens full output by default.

## Run stats and token usage

The composer's context ring summarizes the latest generation's context usage for the active model. Clicking it opens the context usage card:

- **Context** — tokens used / window, cache efficiency for the last request (percentage rounded; 99.5% to below 100% shows one decimal, so 100% means a full hit), percentage used and tokens remaining, plus a compaction threshold bar when compaction marks are available for the agent and model. A model with no context window metadata shows "Window unknown" and the composer blocks sending with a warning card.
- **Breakdown** — sections from the latest `model.stats` request plan (system, skills, tools, notes, history, free), with expandable branches and the note "Estimated from chars/4; provider totals may differ".
- **Tools** — direct and deferred tool counts.
- **Last step** — input cache-miss tokens, cache-hit tokens, cache-write tokens when nonzero, output text tokens, reasoning tokens, and inference speed (tokens/second).
- **This run**, **Thread**, and **Subagents** rollups — step count (when more than one), cache miss/hit/write tokens, output text, reasoning tokens, model time, speed, and cost when priced. Subagent usage is partitioned from nested spawn/map run ids.
- **View model requests →** — switches the inspector to the **requests** tab.

Compaction cards show tokens before → after. The journal transcript also shows a "Summarized context N → M" separator and dims runs covered by the latest compaction. Retry banners show `model.retry` attempts ("Retrying attempt a/b · next in Ns" or a resume time) and `model.throttle` quota waits (`rpm`, `rpd`, `tpm`, `tpd`), with a live countdown.

## Detail modes

Settings → Chat controls how much activity is expanded:

| Setting | Options | Behavior |
| --- | --- | --- |
| **Feed detail** | **Manual** (default), **Quiet**, **Full** | Manual opens blocks only on click. Quiet follows the currently live block (opening thinking/tool activity while it is live) and folds non-live blocks. Full keeps everything open by default. |
| **Tool display** | Per-tool rules: **Hidden**, **Preview** (default for unlisted tools), **More** | Hidden omits the call. Preview shows the compact line with **More**. More opens the full output by default. Rules match exact tool names and are added by searching the organization's tool catalog or typing a custom name. |
| **Always show message actions** | On (default) / Off | When on, copy/reply/speak/branch actions stay visible under messages at reduced opacity; when off, they appear on hover/focus (always visible on mobile). |
| **Font size** | **Small**, **Medium** (default), **Large**, **XL** | Sets the chat transcript font size (13 / 14 / 15 / 17 px). |
| **Audio** | Read aloud source, voice, speed; Dictation source, test, language, vocabulary | Configures browser or model speech and transcription sources. |

Workspace detail shortcuts in the transcript: clicking a collapsed tool line expands its detail; the **input** button opens the parameters dialog instead of expanding the result; tool artifacts remain visible even when a tool result would otherwise be collapsed; eval tool results show linked eval cards.

## Question cards

When a run parks for human input (`needs_input`) or a thread has pending approvals, the **HitlPrompt** area appears directly above the composer. The composer is disabled while a question or parked state is active. The specific card depends on the ask:

- **Ask card** (`ask_user` or generic ask) — renders the prompt Markdown, optional radio or checkbox options, a custom answer field ("Your answer…" or "Or type your own answer…"), **Cancel**, and **Submit**. Enter submits, `Shift+Enter` adds a newline; Cancel rejects the ask.
- **Tool confirmation** (`source` `approve` or `permission`) — **ConfirmCard** titled "Allow <tool>?" with summarized input and a preview, optional deny reason, and **Deny**, **Allow once**, **Allow this run** (permission source), and **Always allow** (or **Allow** for non-permission asks).
- **Shell confirmation** — **ShellConfirmCard** "Run this command?" with the command block, a hint showing what **Always allow** will remember (the default command scope derived from the command; there is no separate shell scope selector), deny reason field, **Deny**, **Allow once**, **Allow this run** (permission source), and **Always allow**. Subagent asks show "Subagent · <name>".
- **Network confirmation** — when a `fetch` / `web_search` / browser call asks for a destination, the card shows the host and **Always allow this host**, which writes a `net-host` allow rule.
- **File confirmation** — **FileConfirmCard** for read/list/glob/grep/write/edit/delete/move tools, titled with the operation question (for example "Edit this file?"). Shows the path, remember-scope breadcrumbs for allowed path patterns, deny reason, **Deny**, **Allow once**, **Allow this run** (permission source), and an always-allow action labeled from the selected path scope.
- **Browser login** — **BrowserLoginCard** "Website login needs you" with a remaining-time countdown and modes **Verification code**, **Username & password**, and **Import session**; submitting sends the login input and resumes the ask, Cancel rejects the ask with "website login cancelled".
- **Budget limit** — **BudgetCard** "Budget limit reached" showing used vs limit in steps, tokens, or minutes, an **Extend by** amount field, **Stop**, and **Continue**.
- **Agent change** — when a thread has a pending capability/workspace/run-mode change approval, **AgentChangePromptCard** shows the change summary, expiration, "Nothing changes unless you approve.", Deny reason, **Deny**, and **Approve**.
- **Delegated approvals** — when there is no local pending ask but pending approvals exist for the thread (not `agent_change`), **DelegatedApprovalCards** render the corresponding file/shell/confirm cards or the standard Inbox approval card.

The prompt is focused when a new ask arrives and triggers the approval sound (once per approval id). If you were at the bottom of the transcript when a new prompt appears, the view resticks to the end. In the journal transcript, the ask also appears inline as an **Ask** activity line labeled "Question", "Budget limit reached", or "Capability change awaiting approval", with a **waiting…** indicator while open.

Approval and ask actions go through the run response API (`respond` / `reject` with the `askId`), close matching approval records, and persist permission rules for approved always/run scopes. If the run is no longer waiting, the client reports that the run is no longer waiting for an answer.

## Streaming

Live runs stream events over Server-Sent Events from the run/thread stream:

- **Text and reasoning deltas** update the live tail only; `text-delta` and `reasoning-delta` are live-only events and are not written to the durable journal. On a terminal event the live tail flushes into the persisted feed.
- **Markdown during streaming** splits the text at the last complete block boundary: completed blocks render with full Markdown, math, and highlighted code, while the final incomplete block renders with a lighter streaming renderer. The streaming caret animates unless reduced motion is requested.
- **Mermaid diagrams** render inline from `mermaid` code fences. Hovering shows **Copy** and **Open** actions, and clicking the diagram opens an enlarged modal with zoom, drag panning, fit-to-view, and **Copy code**.
- **Auto-follow** — if you are at the bottom, new content scrolls into view and live text sticks to the end. Scrolling up stops following and shows a down button with an unseen update count; clicking returns to the end and marks the thread read. A **new since last visit** separator appears at the boundary where you last read.
- **Live status bar** — while streaming and at the end, a floating bar shows the currently running tool caption and hint, the number of tool calls in the run, and elapsed time. Thinking lines show a pulsing active indicator and display the streaming reasoning text while live.
- **Stop** — the send button becomes a destructive **Stop**; clicking aborts the local stream and calls the cancel endpoint for the active run. If the POST response arrives after the user aborted, the client cancels the accepted run so it does not continue unwatched.
- **Retries and throttles** — `model.retry` and `model.throttle` events show the retry banner above the composer and in the run status bar; the countdown updates every 500 ms.
- **Reconnect and resync** — on SSE reconnect, the client resynchronizes thread events from the server and refreshes the open thread. Live events also carry a `run-events` stream per active run; persisted events arrive in `journalBatch` flushes and immediately flush boundaries for usage, tool completions, compaction progress, waits, and spawns.
- **Sending while streaming** queues your message rather than cancelling the run (see [Threads and chat](/desk/threads/)).
