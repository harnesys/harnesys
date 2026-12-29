---
title: "Tool reference"
order: 6
description: "How to read the tool reference and where each built-in tool is documented."
---

# Tool reference

This reference documents the built-in tools exposed by the host packs, grouped by what they do. Parameters are given as `name` (`type`, `required?`, constraints/`enum`) with defaults; "required" means the schema lists it in `required` or the tool enforces it at runtime. All tools reject unknown top-level keys unless noted. Every tool accepts a permission policy key `tool:<toolName>` and, when it has a flat `action` parameter, `tool:<toolName>:<action>`; the listed default is the derived gate when no policy is configured (see [Permission gates](/tools/permissions/)).

## How to read tool docs

Each tool entry gives the exact registered name, the pack or host source that provides it, its `group`, `operations`, `sideEffect`, exposure and default gate, then its inputs, results and notable errors. Common conventions:

- **Action tools** — one tool merges related operations behind a required `action`. Unknown actions return an error listing valid actions. `action`-specific fields are rejected for actions that do not accept them by those tools' validators.
- **Pagination** — list tools return `{ items/rows/tools, count, total, offset, limit, nextOffset?, note? }`. Follow `nextOffset` until absent. `compact` returns smaller rows; `detail` adds descriptions or full objects.
- **Batches** — where a tool accepts a batch array (`items`, `issues`, `moves`, `updates`, `comments`, `links`, `attachments`, `facts`, etc.), each entry succeeds or fails independently unless the error is a whole-call validation or access denial.
- **Confirmations** — irreversible actions require `confirm: true` in the arguments; `deny`/`stop` policies are separate.
- **Errors** — schema validation errors are returned as `isError` tool results with paths and hints; domain errors are returned either as `{ error: "..." }` or thrown (and become `isError` results). Blocked calls never execute.
- **Scope** — org, agent, thread, run and source ids come from the run scope, never from caller-supplied identity fields.

## Tool naming

Registered names use lowercase snake_case. Some action tools share prefixes (`issue_*`, `automation_*`, `eval_*`, `org_*`, `workflow_*`, `threads_*`, `agents_*`). MCP tools are `<serverId>__<toolName>`, and add-on tools are `<pack>_<tool>`. Aliases `Read`, `Write`, `Edit`, `Glob`, `Grep`, `LS`, `Bash` and `WebFetch` are canonicalized to `read_file`, `write_file`, `edit_file`, `glob`, `grep`, `list_dir`, `shell` and `fetch`. `load_tools`, `load_skill`, `skills_list` and `Skill` are host core services; `my_inbox`, `ask_user`, `map` and `wait` are the core pack.

## Permission mapping

Policy keys map directly to tool names; operation metadata is technical and drives default gates:

| Default gate | When | Example tools |
| --- | --- | --- |
| `allow` | Every operation is `fs.read` or `read`, or no operations and side effect is `pure`/`read` | `read_file`, `glob`, `grep`, `lsp`, `memory_read`, `knowledge_search`, `plan` `get`, `org_directory`, `issue_list`, `automation_get`, `manager_pulse` |
| `ask` | Any other operation, or a write/destructive/financial/communication/credentialed side effect | `write_file`, `shell`, `web_search`, `fetch`, `browser_login`, `issue_create`, `automation_create`, `eval_suite`, `org_member`, most `agents_*` writes |
| `allow` (no metadata) | Tools with neither operations nor side effect (unannotated host/add-on tools); built-in packs always declare metadata | — |

Action overrides can raise or lower a gate for one action (`tool:skills:list`: `allow`, `tool:automation_action:rotate_secret`: `deny`). Hard gates (file/shell rules, sandbox, mode) still apply.

## Reference pages

| Page | Covers |
| --- | --- |
| [Core and control tools](/tools/reference/core/) | `ask_user`, `map`, `wait`, `my_inbox`, `plan`, `image_generate`, `decide` |
| [File tools](/tools/reference/files/) | `read_file`, `file_read_image`, `extract_file_text`, write/edit/delete/move tools, `list_dir`, `glob`, `grep`, `attach_file` |
| [Shell tools](/tools/reference/shell/) | `shell`, `shell_check`, `terminal`, `hosts_list`, `port_forward`, `remote_copy` |
| [Web tools](/tools/reference/web/) | `web_search`, `fetch`, `browser_fetch`, `browser`, `browser_close`, `browser_login`, `browser_credentials` |
| [Integration tools](/tools/reference/integrations/) | `mcp`, `lsp` |
| [Knowledge and memory tools](/tools/reference/knowledge/) | `knowledge`, `knowledge_search`, `knowledge_read`, `pin`, `memory_read`, `memory_write` |
| [Agent and thread tools](/tools/reference/agents/) | `tools_catalog`, `agents_*`, `modes*`, `mode_presets`, `workspace_switch`, `threads*` |
| [Work and automation tools](/tools/reference/work/) | Issue tools, `automation_*`, `feed`, `workflow_*`, `dashboard*` |
| [Org and admin tools](/tools/reference/org/) | `org_*`, `org_directory`, manager and `eval_*`, `skills`, `sources` |
