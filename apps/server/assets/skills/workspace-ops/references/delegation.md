# Workspace Ops — Delegation

Reference for `workspace-ops` delegation through spawn, handoff and thread wakes, plus state accumulation. Load when delegating work to agents, handing off a thread, waking a colleague's thread, or tracking multi-step execution.

## Delegate

Decision rule: research (read-only, parallel) goes to `agents_spawn` delegates; ownership of a thread goes to a top-level specialist via `agents_handoff`; a note to a colleague's existing thread goes to `threads_wake` (below) without touching ownership.

Spawn (delegation):

- Resolve the target from `agents_list` first; `agentId` must be an exact id, unique prefix (8+ chars), or name. Ambiguous or unknown fails.
- `agents_spawn { action: "spawn", agentId, text, modeId? }` starts the target agent in its own hidden child thread and returns `{ ok, threadId, runId, agentId, agentName }`; the child runs in the background and a quiet child thread reports its result back into this thread as a steering message that wakes a new run — end the turn after spawning or continue independent work; never `wait`, sleep or poll for a child.
- Continue the same child thread with `agents_spawn { action: "send", threadId, text }` (busy threads steer at the next safe point, idle threads start a new run with the full prior conversation). `action: "retry"` replaces the child's last user message with new text, stopping an active run and dropping queued messages first. `action: "stop"` cancels its active run; `action: "history"` reads its transcript for debugging.
- Only the spawning thread can send, retry, stop or read its child threads. Subagent targets (created with `agents_create` action `"subagent"`) have no `agents` pack/group tools and no interactive user; top-level targets keep their own tools and permissions. Write a complete brief: goal, constraints, file paths and expected output.

Handoff (ownership transfer):

- `agentId` must resolve to a top-level agent; the host rejects handoff onto subagent delegates.
- Input usually passes messages plus accumulated state. The run rebinds to the target definition and continues from its `core:start` with the parent's messages; the limits come from the target's stored `budget` (the same run, counters keep their values).

Wake a colleague (threads_wake):

- `threads_wake { threadId, text, dedupKey? }` (a threads tool) posts into another thread's queue and never interrupts a step in progress: an idle thread starts a run now (`delivered` + `runId`), a busy one or a thread parked in `wait` gets it after the run finishes or the wait resolves (`queued`). `dedupKey` is permanent per thread — the same key enqueues at most once, ever — so a retry with the same key is safe; for recurring wakes put the date in the key, otherwise later days coalesce into the first. Group threads reject wakes; address that agent in the group chat. Read what is still pending with `threads action "inbox"`.
- Use it to hand a fact or a request to the colleague who already owns the thread; use `agents_handoff` only when you are giving up the current thread, `agents_spawn` for delegated work in its own child thread.

State accumulation:

- `control:assign` with `patch: { key: Expr | literal }`; expressions read slots (`$input`, `$state`, `$output`, `$resume`).
- For concurrent writes to the same slot set `state.reducers` (`replace` vs `merge`) to avoid race conditions.

Track execution with the plan tool: each step names an owner and exit criteria; update statuses with one batched `plan` action `item_update` (`items` array) after each round. Re-spawn children with sharper questions rather than repeating the same prompt.
