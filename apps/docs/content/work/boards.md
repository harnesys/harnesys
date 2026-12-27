---
title: "Boards and columns"
order: 1
description: "Creating boards from templates or imports, column categories and entry flags, templates, immutable keys, and archiving."
---

# Boards and columns

## Creating a board

In the WebUI, **New board** opens the board preset dialog. Pick a built-in template (**Dev**, **Simple**, **CRM**, **Blank**), a saved **Board preset**, or **Import board from JSON**. Templates create a board with columns and no rules; saved presets and imports go through the import mapping dialog. After the template choice, **New board** opens the create dialog to set the name, description, icon, color, owning unit (**Owning unit**, optional), and **Concurrent runs**; **Create board** opens the board, while canceling deletes the placeholder template board.

Via the API or the `board` tool, `POST /api/orgs/:orgId/boards` (`board` action `create`) requires either `template` or an explicit `statuses` array (at least two), never both. Other fields are `name`, `description`, `color`, `icon`, `departmentId`, `maxRunsPerStatus` (board-default run cap, default 10), and `maxConcurrentRuns` (positive integer or null for unlimited). Board creation, column edits, imports, and presets validate at least two columns, exactly one entry column, unique keys, and non-empty labels.

Board settings (**Board settings** in the board header) edit the name, description, color, icon, owning unit, **Column run cap** (`maxRunsPerStatus`, default 10), and board **Concurrent runs** limit. The owning unit is where escalation starts for this board's issues: targets such as Subject lead walk that unit's lead chain; without an owning unit, the assignee's primary unit is used. The dialog also hosts the shared organization labels manager and a **Columns and automation** section with **Open Automation flow**. Board fields update with `board` action `update`; columns and rules are not changed through board settings. The owning unit has its own `board` action `unit_set`.

Columns and rules live on the **Automation flow** view. **Add column** asks for a name, category, and **Entry column** flag. Clicking a column opens **Column settings**: color, name, the immutable key (shown in mono), category, **Entry column**, **Concurrent runs**, **Run cap** (per-column `maxRunsPerStatus` override; blank uses the board default), **Board order** (move earlier/later in Board and List views), and **Delete column**. Deleting a column with cards opens a dialog to move those cards to another column first; the API/tool `board_status` action `remove` only removes an empty column and requires `confirm: true` on the tool. A board always needs at least two columns.

**Export** in board settings downloads a `harnesys.board` JSON document (v1, or v2 with embedded published workflow snapshots when the board has workflow constructs) named `<slug>.board.json`. **Board preset** saves the board definition as an org board preset for reuse. **Import board from JSON** parses the same format and maps exported actors, agents, labels, departments, execution profiles, and workflows to existing or newly created org items. See [Formats](/reference/formats/) for the stored document shape.

## Column categories

Every column has one category:

| Category | UI behavior | Engine behavior |
| --- | --- | --- |
| `backlog` | Cards wait; runs do not settle here. | No agent runs start; no settle edges. New cards can be created in the entry column. |
| `started` | Cards work; connect settle edges to move them onward. | Only this category starts runs on entry or assignment. Settle edges are declared from started columns. |
| `finished` | Terminal column; completed cards stop here. | Entering closes the issue (`closedAt`), stops an active run (a run moving its own card into a finished column is exempt), and cancels active script/workflow gates. |
| `cancelled` | Terminal column; cancelled cards stop here. | Entering closes the issue and stops an active run, including when the run moves its own card. |

Moving into a finished or cancelled column posts a `Run stopped` comment when a run was stopped. An issue in a finished/cancelled column is closed for blocker-release purposes: a `blocks` dependency counts as closed when its card sits in a finished or cancelled column or is archived, not merely when it has a comment or a close comment. Moving a card out of a column waiting on a script or workflow gate cancels that gate. Category changes take effect immediately and are reflected in flow warnings (`missing-executor`, `dead-end`, `missing-outcome`).

## Entry flags

Exactly one column must have `isEntry: true`. Board creation, column edits, imports, and preset validation reject zero or multiple entry columns (`entry-count`), fewer than two columns (`too-few`), duplicate keys (`dup-key`), and empty labels (`empty-label`); the flow panel also blocks turning off Entry on the last entry column with **An entry column is required** (turn on Entry for another column first). Adding a new column with **Entry column** on, or updating a column with `isEntry: true`, clears the previous entry column atomically.

New issues created without an explicit `statusKey` land in the entry column. In the WebUI, **New issue** uses the entry column, while a column's quick-create button creates the draft in that column (quick-create is offered on non-closed columns); if the board has no entry column, the UI shows **No entry column** and asks you to turn on Entry in Automation flow. Subtasks created from a card start in the card's current status and inherit its source; epics and their children use the entry column for new cards. The entry column can be a backlog or started column; if it is `started` and has an assign rule, creating a card in it starts the rule engine immediately.

## Templates

The four built-in templates are defined in `BOARD_TEMPLATES`:

| Template | Display name | Description | Columns (key: category, entry) |
| --- | --- | --- | --- |
| `dev` | Dev | Backlog to review workflow | `backlog` (backlog, entry), `todo` (started), `in_progress` (started), `in_review` (started), `done` (finished), `cancelled` (cancelled) |
| `simple` | Simple | Todo, doing, done | `todo` (backlog, entry), `doing` (started), `done` (finished) |
| `crm` | CRM | Lead pipeline | `lead` (backlog, entry), `qualified` (started), `negotiation` (started), `won` (finished), `lost` (cancelled) |
| `blank` | Blank | Minimal board | `backlog` (backlog, entry), `in_progress` (started), `done` (finished) |

All four ship with `rules: []`, so a fresh template board is a manual board until you add settle edges and executors. Note that in `dev`, `todo` is `started`, not backlog: a `status_entered` assign rule on Todo starts an agent as soon as a card enters it. `simple`, `crm`, and `blank` use different status keys; read the board before wiring rules. Saved **Board presets** store an exported board body (`kind: "board"`, name, description, color, icon, statuses, rules, references); the preset picker lists them under **Board presets**, and choosing one opens the import mapping dialog. A board preset created from a board with workflows is saved as its board document (the preset dialog sends `document.board`); board import JSON v2 additionally carries workflow snapshots.

## Keys

Column keys must match `^[a-z0-9][a-z0-9_-]{1,38}$` — a lowercase slug of 2–39 characters starting with a letter or digit, with letters, digits, `_`, and `-`. The WebUI derives a suggested key from the column label, transliterating Cyrillic to Latin, replacing other runs with `_`, padding to at least two characters, truncating, and appending `_2`, `_3`, … on collision.

A column's key is shown read-only in Column settings and **cannot be changed after creation** (`board_status` update rejects a key change; the key is the identity used by rules, card status, issue history, feed tags such as `status:<key>`, and board exports). Only the label, category, order, color, entry flag, and limits can change. Status keys referenced by `set_status`, `status_entered`, settle triggers, escalations, and flow edges must exist; deleting a column leaves rules that reference it as dead references, which the engine skips (`dead-ref`) or reports as flow warnings (`dead-ref`, `script-dead-ref`, `workflow-dead-ref`). Label ids are UUIDs; renaming a label does not change its id.

## Archiving

Board settings has a **Danger** section with **Archive board** / **Restore board**. Archiving hides the board from the active list, sets the board status to `archived`, and cascades the archive to every non-archived issue on the board (setting `archivedAt` and archiving linked issue threads, with the same cancellation as issue archive). `GET /boards` hides archived boards unless `includeArchived=true` (`issue_board_list` lists archived boards too), and the columns, rules, and settings are kept. An archived board is read-only in the WebUI (the issue drawer shows "This board is archived — the issue is read-only.") and issue mutations on it are rejected with a board-archived error. Restoring brings the board back to the active list and unarchives the issues that were archived with it.

**Delete board** (in board settings; `board` action `delete` requires `confirm: true`) permanently deletes the board and all of its issues and is irreversible. Archiving a board is not the same as archiving cards: individual issues are archived and restored with `issue_archive` (or by archiving finished cards per column), and deleting an issue removes its attachments and linked thread while archiving cancels its active scripts and workflow steps. See [Issues](/work/issues/) for issue lifecycle and [Board flow](/work/flow/) for how columns, executors, and edges connect.
