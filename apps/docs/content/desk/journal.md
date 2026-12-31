---
title: "Thread journal"
order: 5
description: "The run-by-run journal view for issue and other non-chat threads, how a run is rendered, and the ways to find content inside it."
---

## What the journal records

Every thread keeps a sequenced journal of its runs. The journal is the durable record of what happened: user messages, model generations, tools, subagents, asks and approvals, waits, compactions, memory updates, errors, and terminal results. In the desk, the **thread journal** view is used for issue threads (and other non-chat thread kinds that are not direct, group, chat, subagent, or workflow). Conversation threads use the conversational transcript layout described in [Transcript and run details](/desk/transcript/); both read the same underlying run events.

The journal view:

- Loads the tail of the thread and shows a **Load earlier messages** button with the hidden count when older runs are available. The render window shows 12 runs at a time by default.
- Separates runs with a `RUN 01` style divider that shows the run's task label and its status: **COMPLETED** (muted), **RUNNING** (live), or **FAILED** (destructive). The task label comes from the first user message of the run, stripping hidden prompt tags and rendering issue/wake event titles when applicable.
- Shows a pending compaction card with a **Cancel** button while a manual compaction is waiting to start, and a running compaction card while one is in progress.
- Shows a failed launch error card with a **Retry** action when the thread has a launch error but no active run; retries re-nudge issue threads or reissue the failed run.
- Opens with a **Continue** button below the feed; clicking it reveals the full chat composer for the thread. Workflow step threads are read-only and show a read-only notice instead of a composer.
- Marks the thread read when the view is at the end, and tracks whether you are viewing the end to suppress "run finished" side effects while you are looking at them.

## Reading a run

A run renders top to bottom as follows:

1. **Run divider** — `RUN NN`, a hairline, status, and truncated task summary.
2. **User segment** — the message that started the run, including mode and skill directive badges, quoted reply block, attachments, and the author label. Event-triggered runs (issues, triggers, background reports, schedules, webhooks, approvals, workflows) render an **Event wake card** instead of a plain bubble: an icon and kind label, source/status identity, title, facts, Markdown body, and notes. Issue wake cards expose message actions (copy, save as prompt) and a **Retry** action that re-runs the issue task.
3. **Assistant activity** — collapsed by default according to the feed detail mode, grouped on an activity rail. Entries include **Thought** (reasoning text with approximate token count and duration), tool calls (with captions, hint lines, badges such as exit codes or HTTP status, and a **More** / **Less** toggle), subagent spawns (**SpawnLine** with running/done status, step and token badges, per-tool stats, task preview, and an **open** button), handoffs, hooks, content-guard outcomes, sources, and files.
4. **Tool detail** — expandable output rendered by type: file diffs, file content, file entries, grep matches, terminal stdout/stderr with collapsible long output, HTTP response bodies with JSON formatting, or generic text/code. A separate **input** button opens the raw tool input parameters dialog.
5. **Final answer and artifacts** — Markdown answer text, plus any files, images, links, or thread attachments produced by the run collected below the answer.
6. **Compaction notices** — a compaction card showing manual/auto, tokens before → after, and optional summary expansion; an inline separator "Summarized context N → M" separates runs covered by the compaction from live context.
7. **Footer actions** — copy, reply with quote, save as prompt, branch from the run, speak/reply controls, and a branch-point badge linking to child branches. Failed runs show a **Retry** action and, when the failure event is deletable, **Delete**. Message actions are visible on hover unless **Always show message actions** is enabled in Settings → Chat.
8. **Thread status dock** — for issue threads the `ThreadDock` shows the run status bar: running state with **Stop** and **Restart**, failed state with **Retry** / **Re-run task**, idle state with **Re-run** / **Run again**, or empty state with **Run task** when the thread belongs to an issue. The run status bar also displays retry banners with countdowns for rate limits and transient provider retries.

## Searching the journal

The journal view itself has no full-text search inside message bodies. Available ways to locate journal content:

- **Jump to quoted messages** — clicking a quote block jumps to the referenced `threadSeq`, loading an around-message history page if the target is outside the loaded window, and briefly highlights it.
- **Deep links** — `?aroundThreadSeq=<n>` opens the thread at the run containing that sequence number, scrolling the target into view and briefly highlighting it; `?aroundRunId=<id>` opens the thread at the run and highlights its triggering message. Both parameters are removed from the URL after jumping.
- **Threads sidebar search** — the Threads section search filters by thread title and grouping text; it does not search message bodies.
- **Agent tools** — the `threads` tool with action `tail` returns the last run-journal events for a thread (limit 1–100, default 20) and is the supported way to recall tool activity and failures. `threads_search` performs keyword search over people messages and final answers of completed runs (newest first, returning snippets with `threadId` and `threadSeq`); tool outputs and the current run are not searchable. `threads_history` pages older messages around a given `beforeSeq`. See [Agent and thread tools](/tools/reference/agents/).
- **Thread diagnostics export** — **Download thread diagnostics** is available in thread settings. It downloads a zip bundle named `harnesys-thread-<threadId>-<timestamp>.zip` with `manifest.json`, `thread.json`, `errors.json`, `compactions.json`, `runs.json`, `snapshots.json`, `plan.json`, `attachments.json`, `events.jsonl`, raw model requests, and tool outputs. This is the complete journal for offline inspection.

For live streaming behavior and transcript-only controls, see [Transcript and run details](/desk/transcript/). For how runs are executed and resumed, see [Runs](/threads/runs/).
