# Workspace Ops — Delegation

Reference for `workspace-ops` delegation through spawn, handoff and thread wakes, plus state accumulation. Load when delegating work to agents, handing off a thread, waking a colleague's thread, or tracking multi-step execution.

## Delegate

Decision rule: research (read-only, parallel) goes to `agents_spawn` delegates; ownership of a thread goes to a top-level specialist via `agents_handoff`; a note to a colleague's existing thread goes to `threads_wake` (below) without touching ownership.

Spawn (delegation):

- Resolve the target from `agents_list` first; `agentId` must be an exact id, unique prefix (8+ chars), or name. Ambiguous or unknown fails.
- Provide complete input in `{ messages: [{ role: "user", content: "..." }] }` format. Children run sandboxed: no user asks, no approval-gated tools, no spawning further children, no `control:interrupt`/`wait`/`map`, and no `plan` write actions (`save`/`item_update`/`delete`) or `pin_*` writes. The full allow/deny list is in `agent-creator` §5 and the `harnesys-system` runtime reference.
- Delegates inherit your effective shared sources and their levels; the child's own record can only clip them. `sourceIds`/`sourceLevels` narrow further — an id outside your sources or a level above yours fails. `workspace` moves the child run root (not just cwd): `inherit` (default), `thread`, `source`/`worktree` with an optional `subpath`, or an absolute existing `folder`. The final path must exist, be a directory, and be readable by you; a `folder` must also be outside protected roots. The child can never exceed your file access; a container-isolated parent accepts only paths inside its mounted primary/thread directory.
- Children cannot answer asks: cap each spawn by `maxSteps` only and keep `agents` pack/group tools out of their definitions (agents_*, modes, modes_list, mode_presets, tools_catalog, agent_change_*; nesting ban).
- Spawns always run in background: the call returns started handles immediately; a settling child's report enters this thread as a steering message and wakes a new run — end the turn after spawning (or continue independent work); never call `wait`, sleep or poll for a child. Full child output comes from `agents_run` action `status` (`spawnId`, `output: true`).

Handoff (ownership transfer):

- `agentId` must resolve to a top-level agent; the host rejects handoff onto spawn delegates.
- Input usually passes messages plus accumulated state. The run rebinds to the target definition and continues from its `core:start` with the parent's messages; the limits come from the target's stored `budget` (the same run, counters keep their values).

Wake a colleague (threads_wake):

- `threads_wake { threadId, text, dedupKey? }` (a threads tool) posts into another thread's queue and never interrupts a step in progress: an idle thread starts a run now (`delivered` + `runId`), a busy one or a thread parked in `wait` gets it after the run finishes or the wait resolves (`queued`). `dedupKey` is permanent per thread — the same key enqueues at most once, ever — so a retry with the same key is safe; for recurring wakes put the date in the key, otherwise later days coalesce into the first. Group threads reject wakes; address that agent in the group chat. Read what is still pending with `threads action "inbox"`.
- Use it to hand a fact or a request to the colleague who already owns the thread; use `agents_handoff` only when you are giving up the current thread, `agents_spawn` for throw-away research.

State accumulation:

- `control:assign` with `patch: { key: Expr | literal }`; expressions read slots (`$input`, `$state`, `$output`, `$resume`).
- For concurrent writes to the same slot set `state.reducers` (`replace` vs `merge`) to avoid race conditions.

Track execution with the plan tool: each step names an owner and exit criteria; update statuses with one batched `plan` action `item_update` (`items` array) after each round. Re-spawn children with sharper questions rather than repeating the same prompt.
