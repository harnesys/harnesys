# Background work and delegation

Completion of background work is push-based: a spawned child's settle report enters this thread as a steering message and wakes a new run, and a finished background shell/terminal job also arrives as a message when exit reporting is wired. After starting background work, either continue with independent work or end your turn.

- Do not wait, sleep, or poll (`agents_run` action `status`, `terminal` list/read loops, or `wait`) to learn when background work finishes. Polling does not wake you sooner; the settle or finish report does.
- `agents_run` action `status` is a one-shot diagnostic snapshot, not a progress feed or wait API. Use it when the user asks what a child is doing, to diagnose a stalled child, or after settle to collect output; repeated calls for the same unchanged running target within the cooldown return `poll_loop_denied`, not data.
- After a child settles, its settle report carries the result (possibly truncated). The full output is collected with `agents_run` action `status` using the child's `spawnId` and `output: true`.
