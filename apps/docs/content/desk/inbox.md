---
title: "Inbox"
order: 4
description: "What appears in the Inbox section, how filters and archive views work, item detail and approval actions, and escalation notices."
---

## What lands in the inbox

The Inbox is the first section on the rail. Its badge shows two numbers:

- A destructive badge with the count of non-hidden threads that currently have a `lastError`.
- An amber badge with the number of unread Inbox items plus non-errored threads whose active run is `waiting` or `needs_input`, or whose events contain an open `ask` or `wait.started`. Workflow step threads are hidden from the Inbox.

The Inbox combines server items with thread state:

1. **Notifications** addressed to your actor, including read-only organization notices (`recipientActorId: null`, marked with an **Org** badge). Notification kinds are `system`, `assignment`, `mention`, `escalation`, `structure`, `agent`, `approval`, `workflow`, and `feed`.
2. **Eligible pending approvals** for your actor. These appear as kind `approval` with source `approval`.
3. **Memory promotions** awaiting review (`memory_promotion`), shown as one item per agent with pending promotion candidates.
4. **Skill updates** awaiting review (`skill_update`), shown as one item per pending skill update proposal with the skill name, rationale, and proposed diff.
4. **Waiting threads** and **failed threads** are appended only in the **Unread** view, as section keys `waiting` and `error`.

The sections are shown in this order when they have entries: Errors, Approvals, Feeds, Memory promotions, Skill updates, Waiting threads, Workflows, Escalations, Mentions, Assignments, Agent notices, Structure, System. Each row shows the kind icon and tone, title, a metadata line (notification text, field summary, "Review and decide" for approvals, or "Org notice"), and relative time. Approvals show their pending/decided status, and read-only notices show the **Org** badge.

## Filters and status

The Inbox actions menu (the section menu button) provides:

- **Show** — **Unread** (default) or **History**. Unread shows unread notifications, pending approvals, unreviewed memory promotions, waiting threads, and error threads. History shows non-archived notifications (read and unread) and decided approvals (`approved`, `denied`, `cancelled`, `superseded`), without memory promotions or waiting/error thread rows.
- **Sections** — toggle each section kind on or off. Sections with unread entries show their unread count next to the label, including when the section is hidden. Hidden sections are removed from the grouped list. Group headers on the list can also be collapsed by clicking them; collapsed kinds are stored with the filter state.
- **Sort by** — **Newest first** (default) or **Oldest first**.
- **Actions → Mark all read** — appears while Unread is selected; marks all personal notifications as read and reports how many were updated ("Inbox updated · Marked N notifications as read." or "Nothing to mark").
- **Reset filters** — appears when status, hidden sections, or sort differ from defaults.

The Inbox filter state (status, hidden kinds, collapsed kinds, sort) is stored in `harnesys.inbox-filter`. The section search field filters entries by Inbox item title, body text, field labels and values, waiting/error thread titles, and agent names. A **Load more** button appears when the server has another page of Inbox items.

Above/across the list you can switch between **List** and **Archived** views with the archive toggle. The Archived view shows archived notifications, archived approvals, and archived threads; memory promotions are only listed in the List view (not in History or Archived). Its empty state is "No archived inbox items". Other empty states are "All caught up" in Unread, "No inbox history" in History, and "No matches / Adjust the inbox filters or search." when filters hide everything.

## Item detail

Clicking a notification row opens the Inbox event dialog. Approvals open the approval detail dialog instead. Opening an unread feed event automatically marks it as read. The detail view shows:

- The kind icon, kind label, status pill (**Unread** or **Shared with organization** when read-only), title, and relative creation time with an absolute timestamp tooltip in the organization time zone.
- For workflow items with human-task data, an inline workflow input form when the matching task can be found; otherwise a note that input is answered from the run page, with a way to open the run.
- For memory promotions, the promotion review list: select one or more pending notes, then **Approve selected** or **Reject selected**. Selecting all or reviewing all pending notes closes the dialog when none remain.
- The Markdown body text when present.
- A fact list of notification fields. Status values get a tone dot and formatted label; timestamps are formatted in the organization time zone; links in field data open through the link; technical IDs and timestamps are collapsed under **Details N** when primary fields exist.

The footer offers context actions:

- **Delete** for notifications (not approvals and not memory promotions). Deleting closes the dialog.
- **Mark read** when the item is unread (unread feed events are marked read automatically on open).
- **Open issue**, **Open thread**, **Review approval**, **Open run**, **Open feed**, or **Open** depending on the source. Opening an issue selects it on its board and opens the issue drawer; a thread opens its tab; a workflow run opens its run route; a feed opens the feed route.

Read-only org notices do not become unread and are labeled "Shared with organization". Approval detail dialogs show kind-specific content: shell command details, file path and access action, agent/thread change diff, spend budget, or generic tool context, with the decision controls in the footer.

## Acting on items

Rows and detail views support the following actions:

- **Mark read** on an unread notification. The Inbox cache updates immediately and the server persists the read state for your actor.
- **Archive item** / **Restore item** toggles between the List and Archived views. Approvals are archived through the approval archive endpoint; notifications are archived through the notification archive endpoint.
- **Delete notification** appears on archived non-approval items and in detail views. Memory promotions and skill updates have no archive, mark-read, or delete row actions; they are resolved only by approving or rejecting them. A skill update item opens the proposal diff with **Approve & save version** and **Reject** (optional reject note). New proposals notify organization owners with a toast; approving or rejecting records an audit event, appears in the skill editor's **History → Proposals**, and sends the decision plus reject comment back to the originating thread agent as a wake message.
- **Mark all read** in the Unread view's actions menu.
- **Open** the subject (issue, thread, run, feed, or approval).

Approvals have decision controls right in the row and detail dialog:

| Kind | Primary actions |
| --- | --- |
| Generic tool / question / memory | **Approve**, **Once** (when `approve_once` is offered), **This run** (when run-scoped approval is offered), **Deny**, optional note. |
| Shell command | **Allow once**, **Allow this run**, **Always allow** (using the default command scope derived from the command); **Deny** with optional note. |
| Network host | **Allow once**, **Allow this run**, **Always allow this host** (writes a `net-host` allow rule); **Deny** with optional note. |
| File access | **Allow once**, **Allow this run**, **Always allow** using the path scope breadcrumbs; **Deny** (or **Block path** when applicable); optional note and block-path checkbox. |
| Spend | **Approve +N** with an editable unit amount (steps, tokens, or minutes, shown as `min`), **Close now** if offered, **Deny**, optional note. |
| Agent change | **Approve** / **Deny** with optional note and an expiry notice; nothing changes unless approved. |

Decisions show a confirmation dialog ("Approve this request?", "Deny this request?", etc.). If another surface decided first, the client reports "Already decided". **Stop run** appears when the approval is pending on a run-parked source and cancels the parked run. Deciding an approval can persist a permission rule (for example a shell or file rule) and resumes the waiting run.

## Escalations

Inbox entries with kind **Escalation** come from escalation policies. Settings → Organization → **Escalation policies** edits policies for `issue.unassigned`, `issue.stalled`, `issue.overdue`, and `approval.pending`, scoped to the whole organization or a unit; the nearest enabled policy wins. The contract also supports `issue.status_aged` for status-age watchdog policies: board-scoped watchdogs are created and edited through `board_watchdog_set`, and unit- or org-scoped versions exist on the org-admin tool surface. A policy holds up to 10 ordered steps, each with an offset in minutes, a target (subject lead, assignee, assignee's unit lead, unit lead, lead chain, organization role, unit members, or a specific actor), and an action: **Notify**, **Assign issue**, or **Set status**. Approval subjects can only notify; assigning requires a single-actor target.

When a step runs, **Notify** creates an `escalation` notification for the resolved recipients with the issue or approval context and deduplicates repeated notifications for the same event and recipient. **Assign issue** assigns the issue and dispatches it when the board column allows dispatch; **Set status** moves the issue to the specified status. Failed or skipped steps are recorded on the escalation event. Default policies exist when an event has none configured (Unassigned issue, Stalled issue, and Pending approval). Policy configuration and trigger timing are covered in [Dispatch and escalation](/work/dispatch/) and [Issues](/work/issues/).
