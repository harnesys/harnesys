# Background work and delegation

Completion of background work is push-based: a child's settle report enters this thread as a steering message and wakes a new run, and a finished background shell/terminal job also arrives as a message when exit reporting is wired. After starting background work, either continue with independent work or end your turn. Do not wait, sleep, or poll (`agents_run` action `status`, `terminal` list/read loops, or `wait`) to learn when background work finishes.

## `agents_spawn` (child threads)

`agents_spawn` gives another agent its own hidden child thread with normal thread durability, history and restarts. `spawn` starts it with a brief and returns `{ threadId, runId }`; `send` continues or steers that thread (`threadId` from spawn or the settle report); `retry` replaces the last user message with new text (stopping an active run first); `stop` cancels its active run and drops pending queued messages; `history` reads its transcript for debugging. When the child thread goes quiet, its result is pushed into this thread as a steering message.

Diagnose and continue these children only with `agents_spawn` actions and `threadId`. The settle report may truncate the body; `history` returns the full transcript. Do not call `agents_run` for them: that board lists a different kind of child and stays empty for thread spawns.

## `agents_run` (in-thread background)

`agents_run` controls in-thread background children keyed by `spawnId` (graph `control:spawn`, map workers, and the legacy in-thread spawn path). Action `status` is a one-shot diagnostic snapshot (board without `spawnId`, or one child with `spawnId`; `output: true` adds settled final output), not a wait API; repeated calls for the same unchanged running target within the cooldown return `poll_loop_denied`. Use it when the user asks what an in-thread background child is doing, to diagnose a stalled one, or after its settle to collect truncated output.
