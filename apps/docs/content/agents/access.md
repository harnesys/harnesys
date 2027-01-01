---
title: "Access and file rules"
order: 5
description: "Shared sources, workspaces, file access rules, and host-scoped exceptions for an agent."
---

## Workspace roots

An agent's working root is resolved at the start of each run from layers, highest priority first: the run's explicit workspace request, the thread's workspace reference, the agent's `defaultWorkspaceRef`, then the thread directory fallback. The agent default can be:

- **Thread directory** — the default; each thread gets its own private directory under the thread layout. The full path is shown in the runtime prompt.
- **Source root** — an organization source, optionally with a relative `subpath`. Selecting a source in the Execution pane sets `{ kind: "source", sourceId, subpath? }`.
- **Custom path** — an absolute folder on the local host (outside the protected organization data directories). The server fills `hostId` with the local machine id if omitted.
- **Unsupported for agent defaults** — `inherit` is rejected with "agent default workspace cannot inherit a parent layer", and `worktree` with "agent default workspace cannot be a worktree". Worktrees belong to a specific thread or issue execution.

The UI note in the Sources section says: "All agents can work in the org workspace." The **Default workspace** selector shows **Thread directory**, sources with their paths, the current custom folder if any, and **Custom path...** which opens a folder browser. A subfolder field appears next to the selector for source-backed workspaces and saves on Enter or blur; a subfolder must not start with `/` (`Subfolder must not start with a slash`).

Workspace validation on save enforces: source exists (`workspace source not found`), subpath is a safe relative path, folder is absolute, and folders inside protected roots are refused.

## Shared sources

Shared sources list every source in the organization. Each row has a three-way segment: **—** (no access), **Read**, or **Edit**. Selecting Read or Edit adds the source id to `sharedSourceIds` and records `sourceLevels[sourceId]`; choosing **—** removes the id. A shared source without an explicit level defaults to `edit` at runtime.

Boundaries of shared sources:

- Source root mappings are injected into the runtime prompt with source name and index state, so the agent knows what is available.
- During a run, each shared source becomes a derived allow rule for its resolved root on that host: `allow` with the configured `read` or `edit` action.
- Source distribution matters. Host-bound sources show the host name from the fleet query and require placement on that host; sources on a cloud drive show **Cloud drive**. Host-bound source readiness and host pinning are enforced at placement time; see [Execution and placement](/agents/execution/).
- Spawned children inherit the parent's shared sources and levels by default. A spawn call can pass a subset of the parent's shared sources (`sourcePaths` / `sourceLevels`) and may only lower a level; an upgrade is refused with `spawn_source_level_denied`. The child's file access is intersected with the parent's, so a child can never exceed the parent's file access.

Source configuration itself (attaching folders or repositories, VCS, distribution) is described in [Workspace projects](/workspace/projects/) and [Workspace files](/workspace/files/).

## Auto mode overrides

The agent dialog has an **Auto mode** pane that overrides the organization's auto mode classifier per agent: mode (**Inherit from organization**, **Enabled**, **Disabled**), classifier model, and policy prompt. Empty values inherit the organization setting; the organization defaults live in **Settings → Agent setup → Auto mode**. The classifier only handles ask permission prompts and still yields to hard denies, file/shell boundaries, and `PermissionRequest` hooks; see [Permission gates](/tools/permissions/).

## File access rules

The **Rules** pane has two sections:

- **Always allowed without asking** — durable `op` grants created when a user chooses **Always allow** on an approval card. Each row shows the tool policy key rendered as a human label/description (`tool:<name>` or `tool:<name>:<action>`), who decided it, and the date, with **Revoke**. Legacy operation-key rows (for example `fs.read`) render as raw monospace keys. These bypass an Ask gate but never override a hard deny.
- **File paths and shell commands** — explicit exceptions for paths and shell commands. The empty state says "No exceptions. The run's working directory is open by default."

**Add rule** opens a dialog with:

| Field | Values |
| --- | --- |
| Kind | **File path** or **Shell command** |
| Pattern | e.g. `/absolute/path/**` or `git status` |
| Action (file paths only) | **Read** or **Edit** |
| Scope | **This agent** or **All agents in org** |
| Effect | **Allow** or **Deny** |

File path rules must be absolute; the dialog preview flags a relative path with "File path rules must be absolute: start the pattern with "/" (for example /Users/me/Projects/**)". A preview line summarizes pattern, action, effect, and scope. Rules created through the API can also carry `hostId` to target one fleet node; the rule table shows the node name or **any host**, read/edit cells as check/ban/dash, an `org` chip for organization-wide rules, and a **never matches** warning chip when a stored pattern is not absolute.

How file rules are evaluated for a file tool request:

1. Rules are matched by action, host (rule host matches the run host or is null), and glob pattern. Patterns are absolute POSIX-style paths; `*` matches within a segment and `**` matches any number of segments; `~` and non-absolute patterns never match.
2. Any matching **deny** denies immediately: `denied by file rule <pattern>`.
3. Sensitive paths (`.env`, SSH keys, cloud credentials, and similar built-in blocklists) ask on read unless a user allow rule covers them; writes to blocked paths are denied.
4. A path inside the run's primary working directory is allowed unless `primaryAllows` is explicitly false, in which case it asks.
5. Any matching allow rule allows the action (an allow edit rule also allows reading that path); otherwise an edit outside allowed roots is denied, and remaining reads ask for approval.

The denial message names the boundary and the remedy: "Only the user can enable it: agent settings, Sources — share this folder or source with the agent and set its access to "edit"; for a single file the user can add a file access rule instead."

## Tool guard rules

Guard rules are declarative per-agent rules that deny or allow a tool by name and file-path glob before the tool gate, file access rules and permissions run. They are stored on the agent (`guards`, config `guardsJson`, default empty). In the agent editor open **Access → Tool guards**: add a rule or start from an example, edit tool/glob, optional path pattern, Block/Allow, reason and optional id inline, preview the exact result, and reorder rules with the up/down buttons (the order matters: first match wins). Rules can also be set with `agents_create`, `agents_manage` action `update`, or the agent config; `agents_get` returns them. They are not platform defaults: a coding agent that must protect spec files adds its own rules.

Example:

```json
{
  "guards": [
    { "id": "protect-tests", "tool": "edit_*", "path": "**/*.spec.ts", "decision": "deny",
      "reason": "Tests are protected: edits are not allowed" },
    { "id": "allow-fixtures", "tool": "edit_*", "path": "src/fixtures/**", "decision": "allow" }
  ]
}
```

- Rules are checked top to bottom and the first matching rule wins per path. A narrow `allow` before a broad `deny` creates an exception; `allow` only lifts guard denials and never bypasses a permission `deny`, file access denial, sandbox or other hard gate.
- `tool` is a tool name or glob (`edit_file`, `edit_*`, `*`). With `path`, the rule applies to every path argument in the call (including `move_file` target and batch entries) and does not match tools without path arguments; without `path` it matches the tool itself.
- Paths are canonicalized like file access rules (symlinks are followed); relative patterns resolve from the agent's working directory. Path globs support `*`, `**`, `?` and character classes.
- A deny returns a tool error with the text `blocked by guard "<id or tool>": "<tool>" <path?> matches "<pattern>" — <reason>`, which is shown to the model and recorded in the denied calls.
- Validation rejects an empty `tool`, invalid globs, unknown decisions, duplicate ids and more than 100 rules with the exact field path.
- Shell commands are not path-gated by guard rules; use file tools for enforcement or the shell allow/deny rules.

## Read and write boundaries

- **Run root.** The primary workspace directory is readable and writable by default. The thread directory is also allowed for edits; `attachments/**` and `tool-outputs/**` are read-only, and `.runtime/**` is denied for both read and edit.
- **Shared sources.** Each source is read-only or editable according to its level. `read` sources allow reads and derived allow rules; `edit` allows writes. Writes outside allowed roots are refused by the file access policy, not merely gated.
- **Shell.** Shell commands are not path-gated. Core conduct forbids using shell/terminal tools to reach a path a file tool would refuse, and denied access must be reported rather than routed around.
- **Tool policy.** A permission `allow` on a file tool does not grant filesystem access; file access rules and roots still apply. See [Tools and permissions](/tools/permissions/).

## Project visibility

What an agent can see is the union of its run root, its shared sources, and injected context:

- The runtime prompt lists the workspace mode (thread directory, source checkout, worktree, or bound directory) and every shared source with its index state.
- Thread context files (default `AGENTS.md`) are injected into the system prompt from the run root when present and readable; missing, blocked, binary, empty, outside-root, or budget-exhausted files are skipped and recorded in the prompt plan. Limits are 32 KiB per file and 64 KiB total.
- Knowledge and memory retrieval scopes are limited to sources shared with the run. Knowledge corpus indexing is described in [Knowledge](/knowledge/indexing/).
- An agent's shared source list and levels are part of its record and travel with presets as named references; imports resolve them by id or unique name and warn when missing.

## Host access

File access is always evaluated on the host where the run executes:

- Rules with no `hostId` apply on every host; rules with a `hostId` apply only on that node.
- Derived rules are generated per host with the host's id; a source pinned to another node must be reachable there through a rule pinned to that node, which is why the Execution pane notes: "Local profile runs only on the relay. A file rule pinned to another node needs a profile that includes it."
- A host-bound source outside the execution profile cannot be placed; placement fails with an explanation naming the source and host. See [Execution and placement](/agents/execution/) and [Hosts](/fleet/hosts/).
- SSH sources cannot host runs: placement reports `source-on-ssh-host: ... lives on an SSH host. Make the host a fleet node to enable agent runs.` Convert the host to a fleet node or use another source.
