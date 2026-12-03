# Team collaboration migration rehearsal (P7)

Date: 2026-12-03. Worktree: `.worktrees/team-collaboration`. Server: `bun --cwd apps/server src/main.ts`, `STORAGE=sqlite`.
Org: `cafdba2c-...-f697` (masked). Source: consistent `sqlite3 .backup` copy of the dev org. The live `~/.harnesys-dev` database was not modified.

Baseline: pre-P1 copy with no `actors`, `org_schema_migrations`, `thread_members` or `department_members`. The copy contains 3 seeded departments and 4 thread participants (3 `app`, 1 `telegram`); these were seeded in a previous rehearsal because the real dev org has none.

## Result

Pass on the current-run path and on the old-code P2 backup path. D1 user-actor seeding for pre-P1
databases, D2 newer-org boot isolation and R1 (a P2 backup whose ledger already contains `0042` but
has no user actors) are fixed. All nine migrations applied once, the restore drill re-ran to `0050`,
and the second boot was a no-op.

## Ledger and timing

All nine migrations applied once; no duplicate ledger rows. Ledger span 877 ms.

| Version | applied_at | Delta |
|---|---|---:|
| 0042_actors | 15:52:50.936Z | — |
| 0043_structure | 15:52:51.188Z | 252 ms |
| 0044_notifications | 15:52:51.221Z | 33 ms |
| 0045_assignments | 15:52:51.462Z | 241 ms |
| 0046_escalations | 15:52:51.484Z | 22 ms |
| 0047_rule_targets | 15:52:51.506Z | 22 ms |
| 0048_threads | 15:52:51.765Z | 259 ms |
| 0049_escalation_seed_state | 15:52:51.789Z | 24 ms |
| 0050_queue_mentions | 15:52:51.813Z | 24 ms |

First boot to health: 3.785 s. Second boot: 2.841 s, no migration or backup activity. Fresh DB: 9 ledger rows, 0 backups.

## Counts

| Item | Pre | Expected | Post |
|---|---:|---:|---:|
| issues | 11 | 11 | 11 |
| issue_comments | 8 | 8 | 8 |
| issue_executions | 59 | 59 | 59 |
| issue_assignments | — (8 legacy refs) | 8 | 8 |
| threads | 10 | 10 | 10 |
| thread_members | — (10 legacy) | 13 | 13 (10 agent + 3 folded app) |
| thread_read_states | — (7 read threads) | 14 | 14 (7 x 2 active users) |
| thread_participants | 4 | 1 external | 1 (0 app rows) |
| runs | 42 | 42 | 42 |
| run_events | 63,188 | 63,188 | 63,188 |
| agents | 15 | 15 | 15 |
| departments | 3 seeded | 3 | 3 |
| department_members | — (3 leads + 3 refs) | 5 | 5 |
| notifications | 7 | 7; actor cols NULL | 7; 0 non-null |
| approvals | 91 | 91; actor cols NULL | 91; 0 non-null |
| board_rules | 7 | 7 | 7 |
| rule author mapped | — | 1 | 1 |
| actors | — | 17 | 17 (15 agent + 2 user) |
| comments with author actor | — | 8 | 8 |
| escalation_policies / steps / seed markers | — | 3 / 8 / 1 | 3 / 8 / 1 |

`thread_message_queue.mentioned_actor_ids` is present; queue row count stayed 17.

Mapping checks: 0 assignee mismatches, 0 orphan assignment rows, 0 read-state mismatches, 0 unfolded app participants, 0 department lead/primary mismatches, 0 legacy rule actions. All 5 `assign_agent` actions and 2 `notify_owner` actions were rewritten correctly. All comment and issue/thread samples matched the baseline (8 assignees, 10 threads, 8 comments, 11 issues; 0 mismatches).

`PRAGMA integrity_check` = `ok`; `PRAGMA foreign_key_check` = 0 rows on the migrated copy, restore copy and all backups.

## Backups

Latest 3 retained, each about 45.2 MB:

- `org.db.bak-2026-12-03T15-52-50-936Z` — 45,252,608 bytes
- `org.db.bak-2026-12-03T15-52-51-222Z` — 45,285,376 bytes
- `org.db.bak-2026-12-03T15-52-51-507Z` — 45,285,376 bytes

Destructive phases took 241-259 ms including the backup write. Second boot created no backup; fresh DB created none.

## Restore drill

Restored the P2 pre-rebuild backup (`...15-52-50-936Z`, ledger only `0042_actors`) over a separate copy. Boot to health: 4.351 s. `0043`-`0050` re-ran from `15:53:35.345Z` to `15:53:36.008Z`; `0042` kept its original timestamp. Counts survived (issues 11, threads 10, members 13, read states 14, participants 1, assignments 8, agents 15, departments 3, department members 5, notifications 7, approvals 91, rules 7, actors 17). Defaults re-seeded to 3 policies / 8 steps / 1 marker. Integrity `ok`, FK 0. Six backups became the latest 3; zero old backups remained.

## Version guard (D2)

Registry had a bad target (`9999_future_schema`) plus a healthy org. Server listened; boot was not aborted. Bad org `GET /actors` returned 503 `ORG_SCHEMA_VERSION_UNSUPPORTED` with the supported version `0050_queue_mentions`; healthy org returned 200 and migrated to 9 ledger rows. Bad-org backups stayed at 3. Background subsystems logged per-org skips/warnings and continued.

## Old-code P2 backup (R1 fix)

A P2 backup produced by the pre-fix binary has ledger `0042_actors` and **0 actors**. Restoring it
with current code seeds the two user actors idempotently inside the first unapplied version
(`0043_structure`), before P4/P6 read them. Result on the restored copy:

- ledger `0042`-`0050`, 9 rows; `0042` kept its original timestamp;
- actors 17 (2 user + 15 agent), `thread_members` 13, `thread_read_states` 14, 0 `app`
  participants (1 external telegram), 1 rule author, `issue_assignments` 8;
- issues 11, comments 8, executions 59, threads 10, runs 42, run_events 63,188, agents 15,
  departments 3, department members 5, notifications 7, approvals 91, board rules 7;
- `PRAGMA integrity_check` = `ok`; `PRAGMA foreign_key_check` = 0 rows.

A second boot on the restored copy applied no migration, created no backup and logged
`actor.sync ... unchanged=17` plus `departure repair ... units=0 assignments=0 threads=0`.

Fix: `runOrgMigrations` passes `insertUserActorSeeds` as the `seed` callback to every not-yet-applied
version after `0042` when identity membership seeds are present. `insertUserActorSeeds` is
`ON CONFLICT (org_id, kind, ref_id) DO NOTHING`, so the first pass inserts and every later pass is a
no-op. `0042` itself still seeds on first creation; the per-version seed closes the already-recorded
`0042` case.

## Notes

Defaults are lazy-seeded by `EscalationPolicyService.ensureDefaults` on the first policy read or the first 30-second escalation sweep; the rehearsal used `GET /escalation-policies` and observed 3 policies / 8 steps / 1 marker. This is documented behavior, not a defect.

Full artifact set: `/private/var/folders/9n/rd8dcm_j16g_hg2pv661mn3w0000gn/T/opencode/p7-rehearsal/P7_REPORT.md`
(current run) and `.../p7-r1-rehearsal2/` plus `.../p7-r1-boot/` (old-code P2 restore and second
boot).
