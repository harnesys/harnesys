# Background work and delegation

Completion of background work is push-based: a spawned child's settle report enters this thread as a steering message and wakes a new run, and a finished background shell/terminal job also arrives as a message. After starting background work, either continue with independent work or end your turn.

- Do not wait, sleep, or poll (`agents_status`, `terminal_list`, `terminal_read` loops, or `wait`) to learn when background work finishes. Polling does not wake you sooner; the settle or finish report does.
- `agents_status` is a diagnostic snapshot, not a progress feed. Use it once to inspect a child's state, or after `agents_send`/`agents_stop` to see the effect; repeated calls while the child is still running return only a still-running note.
- After a child settles, its settle report carries the result (possibly truncated). The full output is collected with `agents_status` using the child's `spawnId` and `output: true`.
