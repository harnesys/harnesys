---
title: "Limits and defaults"
order: 6
description: "Canonical lookup of agent budgets, compaction defaults, capacity scopes, upload and file size limits, and timeouts."
---

# Limits and defaults

Values below are the constants and schema defaults in the current source. Feature pages such as [Budgets and limits](/agents/limits/), [Compaction](/threads/compaction/), and [Boards](/work/boards/) explain how the limits are enforced.

## Agent budgets

Per-run budget (`config.budgetJson`, `AgentBudget`):

| Field | Default | Meaning |
| --- | --- | --- |
| `budgetJson` absent | `{ "maxSteps": 50, "policy": "ask" }` | Engine fallback when no budget object is stored; delegates force `policy: "error"` |
| `maxSteps` | none (blank) | Hard cap on graph node executions per run; `core:start` counts; a ReAct turn normally spends 2 (`think` + `act`) |
| `maxTokens` | none | Cap on combined input + output tokens per run |
| `deadlineMs` | none | Wall-clock cap from run start |
| `policy` | `ask` | `ask` parks for extension; `error` fails immediately; delegates always `error` |
| `warnAtSteps` | `3` | Runtime warning when this many steps remain; `0` disables; blank uses default |
| `closeOnExhaustion` | `false` | `true` spends a final toolless step to write a closing report |
| `extendDefaultPct` | `25` | Default extension percentage |

Extensions: `max(1, ceil(limit × pct / 100))`; for steps the default also has a floor of `warnAtSteps + 2` when the limit is large enough. Token/time warnings fire below 20% left (`soon`) and at or below 5% (`last`). Per-run limits apply to runs started after a save; spawned children have independent budgets and graph `control:spawn` calls require a per-call `budget.maxSteps` (and a `workspace`) but no token/deadline. Cycles require `maxSteps` or `deadlineMs`.

Daily and model limits:

| Limit | Default | Notes |
| --- | --- | --- |
| `budgetUsdDaily` (agent) | `null` | `<= 0` or blank means no cap; per local calendar day in org timezone (default UTC); checked before dispatch; owner-only through `agents_manage` |
| Organization daily budget (`org_day`) | none | Checked before agent daily limit when invoked |
| `maxConcurrentRuns` (agent) | `null` (unlimited) | Positive integer; checked at run and step admission |
| `agents` hook count | max 50 (`AgentHooksSchema`) | Per agent |
| `agents_spawn` / `map` items | 32 (`SPAWN_ITEM_LIMIT`, `MAP_ITEM_LIMIT`) | Per call |
| `wait` delay | 1 ms–7 days (`WAIT_DELAY_MS_MAX`) | Legacy signal `awaitKey` timeout default 30 minutes |

## Compaction

Context compaction defaults (`packages/harnesys/src/domain/compaction.ts`, `packages/contracts/src/compaction.ts`):

| Setting | Default | Range / notes |
| --- | --- | --- |
| `maxContextTokens` | `262144` | Contract max `2000000`; explicit value wins over `thresholdRatio` |
| `protectTokens` | `32768` | Kept below `maxContextTokens` by at least 1,024 tokens (`MIN_COMPACTION_CUT_TOKENS`) |
| `thresholdRatio` | unset | `0.1`–`1`; when set with a known context window, threshold is `floor(window × ratio)` |
| `outputReserveRatio` | `0.1` | `0`–`0.9`; caps provider-reported context window for reserve |
| `protectRecentRatio` | unset | `0`–`0.9`; used when `protectTokens` not set and window known |
| `protectRecentTurns` | `0` | Trailing user+agent turns kept out of every cut |
| `auto` | `true` | Automatic threshold compaction |
| `preCompactNote` | `true` | Pre-threshold note |
| `preThresholdGapRatio` | `0.1` | `0`–`0.9` |
| `microcompact` | `false` | Experimental tool-result window clearing |
| `microcompactKeepRounds` | `5` | Assistant rounds kept intact |
| `microcompactStepRounds` | `microcompactKeepRounds` (`5`) | Uncleared rounds before a pass |
| `microcompactMinGainTokens` | `256` | Minimum estimated gain |
| `compactionFailureLimit` | `3` | Consecutive summary failures before pausing; `0` = never pause |
| `compactionRapidRefillSteps` | `3` | Steps window for rapid-refill guard; `0` = never pause |
| `rapidRefillMaxCompactions` | `3` | Compactions in window that open the guard; `0` = never pause |
| `overflowCompaction` | `true` | Retry the step with forced compaction on context overflow |

Threshold validation (`CompactionSpecSchema`): `protectTokens >= maxContextTokens` and `protectTokens >= maxContextTokens - 1024` fail with explanatory messages. Context files injected into the prompt: default `AGENTS.md`; `MAX_CONTEXT_FILES = 20`; `CONTEXT_FILE_MAX_CHARS = 32 KiB` per file and `CONTEXT_FILES_TOTAL_CHARS = 64 KiB` total. Tool output defaults: `DEFAULT_TOOL_OUTPUT_MAX_CHARS = 30000`, `HEAD_CHARS = 8000`, `TAIL_CHARS = 8000`; `read_file` default `64000` chars, `2000` lines, `2000` chars/line; grep default 100 results, 30,000 chars, 30 s timeout, max line 2000 chars; list directory default 500 entries. Thread history pages cap responses at `THREAD_HISTORY_PAGE_MAX_BYTES = 1,500,000`. Image handling: max image bytes `3,670,016`, max dimension `1568`, at most `2` materialized images, `12 MiB` total, downscale step `0.7`, token estimate `1600`.

## Capacity

### Run admission scopes

A run is admitted against four scopes (plus provider/model capacity for LLM calls):

| Scope | Limit source | Where configured |
| --- | --- | --- |
| `organization` | `settings.maxConcurrentRuns` | Project Settings / org settings general |
| `agent` | `config.maxConcurrentRuns` | Agent Execution pane |
| `board` | `board.maxConcurrentRuns` | Board Settings (null = unlimited) |
| `column` | status `maxConcurrentRuns` | Automation flow column settings (`boardId:statusKey`) |

If a scope is full (`usage >= limit`), the run is **queued**, not failed, with a reason like `queued: <usage> of <limit> runs busy in <scope>, position <n> in the waiting queue`. Blocking scopes are chosen by the smallest remaining headroom, then by narrowness `column > board > agent > organization`. Board dispatch also has `maxRunsPerStatus`, default `10` (`DEFAULT_MAX_RUNS_PER_STATUS`) when not set on the board.

### Provider/model concurrency and capacity matrix

Model concurrency admission checks `provider` and `model` counters before granting a lease; blocked LLM steps retry (admission retry constant `250 ms`), and leases expire after `MODEL_CONCURRENCY_LEASE_TTL_MS = 6 hours`. Provider/model concurrency limits come from provider/model settings; `GET /api/orgs/:orgId/capacity` returns the matrix entries (`scale: runs | llm`, `scopeKind`, `limit`, `usage`, `queued`, `overLimit`, `owner`) for organization, board, column, agent, provider, and model scopes.

### Workflow and automation capacity

| Limit | Value |
| --- | --- |
| Workflow fan-out per foreach/parallel node | `4096` |
| Workflow agent calls per run | `1000` |
| Workflow agent concurrency | min `1`, default `16`, max `256` |
| Workflow nodes per graph | `1000` |
| Phases | `50`; branch cases `32`; parallel branches `64`; loop iterations `1000` |
| Subflow depth | `8`; retry attempts `20`; schema repair `5`; stall restarts `5` |
| LLM tool-call rounds | default `8`, max `50` |
| Decision node | questions `16`, images `16`, choice options `50`, score levels `50`, instructions `4000` chars, criterion `2000` chars, state text `100,000` chars, image `2,000,000` chars |
| Sandbox default | timeout `5000 ms` (max `60000`), memory `64 MB`, max bytes `1,048,576` |
| Platform event subscription trigger | `perDay: 200`, `throttleSec: 1` |
| Event bus add-on stream buffer | `256` events, flush `250 ms`, keep-alive `15 s` |
| Organization event hub ring | default `8 MiB` or frame cap (see `events-watch-hub`) |
| Task bootstrap (team) | units `20`, agents `20`, board rules `50`, policies `10`, policy steps `10`, depth `20`, idempotency key 8–128 chars |
| Mode preset | tools `128`, disabled tools `64`, skills `32`, id length `48` |
| Login lockout | `5` failures in `15 min` → lock `15 min`; source IP limit returns `LOGIN_RATE_LIMITED` |
| Invite issuance | `10` per org per `60 s` window |
| Webhook incoming rate | token bucket `120` tokens per `60 s` |
| Add-on service quotas | log `1000` lines/min; `runs.dispatch` `60`/min; `threads.compact` `6`/min; files read/write `50/s`, burst `100` |
| Add-on supervisor | startup `15 s`, ping every `15 s`, pong `5 s`, `3` misses restart, idle timeout `5 min`, backoff `1 s`→`60 s`, crash threshold `5` in `10 min`, RSS limit `512 MiB`, shutdown `5 s`, SIGTERM grace `2 s` |
| Session tokens | access TTL `10 min`; refresh idle `7 days`; refresh absolute `30 days` |
| Presence offline | `90 s` (`PRESENCE_OFFLINE_AFTER_MS`) |
| Lease defaults | TTL `15 s`, renew `5 s`, claimer sweep `5 s`, stale grace `60 s` |
| Archive retention | worker tick `60 s` (per-org retention days configured in settings) |

## File and upload limits

| Limit | Value | Source / behavior |
| --- | --- | --- |
| HTTP request body | `64 MiB` (`MAX_REQUEST_BODY_BYTES`) | Global Brix body limit; `413 PAYLOAD_TOO_LARGE`; add-on routes default `64 KiB` body, public routes additionally capped by `MAX_PUBLIC_BODY_KB` |
| Editor read/write | `2 MiB` (`MAX_EDITOR_BYTES`) | Content API `ContentTooLargeException` |
| Content download | `100 MiB` (`MAX_DOWNLOAD_BYTES`) | Download endpoint/dir; SFTP read limit also `128 MiB` |
| Content tree | `20,000` entries (`MAX_TREE_ENTRIES`) | Truncates with `truncated: true` |
| Search | query/mask `200` chars, dir `400`, replacement `1000`, limit `1000`, matches `500`, file `2,000,000` bytes, line `400` chars | Content search contract |
| Thread transcript search | query `1`–`500` chars, limit `1`–`50` (default `20`), snippet `320` chars | `ThreadSearchQuerySchema`; SQLite FTS5 / Postgres tsvector |
| Thread/feed attachments | `20 MiB` (`MAX_ATTACHMENT_BYTES`, `FEED_ATTACHMENT_MAX_BYTES`) | Upload and add-on attachment bridge; fleet fetch returns `413 ATTACHMENT_TOO_LARGE` |
| File paste/upload in WebUI | browser file upload uses `writeProjectFileBytes`; large over-limit requests fail with API error | No client-side quota beyond server limits |
| Knowledge document | `2,000,000` bytes (`KNOWLEDGE_MAX_SIZE_BYTES`) | Index/read; chunk `1200` chars, overlap `150`, embed batch `64` (memory `16`) |
| Add-on package install upload | `32 MiB` archive (`MAX_UPLOAD_ARCHIVE_BYTES`); archive decompressed limit `128 MiB` | Upload/install use case and extraction |
| Add-on manifest descriptors | `256 KiB` per manifest/descriptor (`DESCRIPTOR_MAX_BYTES`), icon SVG `65,536` bytes, notes `256 KiB` | Catalog loader |
| Add-on event payload | `64 KiB` | `events.emit` host service |
| Add-on files service | chunk `4 MiB` (`MAX_CHUNK_BYTES`) | `files.read`/`files.write` |
| Add-on HTTP fetch response | `8 MiB` (`MAX_RESPONSE_BYTES`) | Host HTTP service |
| Add-on skill bundle | 32 supporting files, `256 KiB` per file, `1 MiB` total (plus `SKILL.md` body max `64,000` chars) | Skill content family / lint |
| Agent preset archive | `8 MiB` archive and body, `64` agents, depth `6`, `200` skill files, `512 KiB` per skill file | `AGENT_PRESET_*` / `AGENT_BUNDLE_*` |
| Skill bundle export | `200` files and `512 KiB` total per org skill | `org-skills.adapter` |
| Secret value | `64 KiB` (`MAX_SECRET_VALUE_BYTES`) | Vault store |
| Git untracked commit diff file | `500,000` bytes | Commit diff preview |
| Workflow JSON Schema | `200,000` bytes | Workflow definition validation |
| Workflow artifacts | `64 KiB` inline threshold (larger become artifacts) | Runtime settings |
| SFTP | packet `256 KiB`, chunk `32 KiB`, read file max `128 MiB` | SFTP framer/transfer |
| SSH process output | default `1 MiB` per command | `ssh-process` |
| Host job log tail | `64 KiB` (`LOG_TAIL_MAX_BYTES`) | Stored job log |
| Process job output file | `64 MiB` (`MAX_OUTPUT_FILE_BYTES`) | Background job output |
| Eval fixtures/artifacts | fixture files `32`, `256 KiB` total; artifact text `128 KiB`, total `512 KiB`; suite artifact `256 KiB`; prompt/variant instructions `20,000` chars; command timeout max `120,000 ms`; scorecard payload `64 KiB`; judge max output `800` tokens | Eval contracts/adapters |
| Provider response buffer | `2 MiB` (`MAX_RESPONSE_BYTES`) | Provider HTTP adapter and dashboard source runner |
| Push payload | payload-too-large is a push send failure reason | Push sender |

## Timeouts

| Operation | Default / max | Source |
| --- | --- | --- |
| Shell / terminal blocking call; shell pack `timeout` default | default `120,000 ms`, max `600,000 ms` | `DEFAULT_SHELL_TIMEOUT_MS`, `MAX_SHELL_TIMEOUT_MS` |
| Terminal read `until` wait | max `30,000 ms` | `READ_TIMEOUT_MAX_MS` |
| Grep / ripgrep | `30,000 ms` | `DEFAULT_GREP_TIMEOUT_MS` |
| Tool `fetch` HTTP | default `30,000 ms`, max `600,000 ms` | `DEFAULT_HTTP_TIMEOUT_MS`, `MAX_HTTP_TIMEOUT_MS` |
| Browser CLI call / page fetch | `60,000 ms`; navigation `60,000 ms`; manual login `120,000 ms`; engine version probe `5,000 ms` | browser pack |
| SearXNG search | `10,000 ms` | search provider |
| Model stream idle timeout | `300,000 ms` default unless generation setting overrides | `ai-llm-adapter` |
| Agent hook handler | command/http/mcp_tool `600 s` (`30 s` for `UserPromptSubmit`); prompt `30 s`; agent `120 s`; per-hook/handler `timeoutS` overrides | `defaultTimeoutS` |
| Add-on host call | default `30,000 ms` (`DEFAULT_TIMEOUT_MS`); `events.emit` `5,000 ms`; add-on source backend `60,000 ms`; supervisor notify `30,000 ms`; add-on DB statement `5,000 ms` | add-on dispatcher/services |
| Add-on install git clone | `120,000 ms` | plugin git adapter |
| Trigger/board scripts | default `30 s`; board and automation gate/post max `600 s`; scripts-only automation job max `3600 s`; automation pre-run gate before agent max `600 s` | trigger scripts contract |
| Workflow wait / timeout / deadline | wait max `7 days`; timeout and deadline max `30 days`; default LLM node `timeoutS` `60` (max `3600`); backoff max `3,600,000 ms` | workflows-common |
| Approval decision | `10 min` TTL (`APPROVAL_DECISION_TTL_MS`); inbox stale warning after 1 h (UI) | approvals |
| Fleet invite TTL | default `15 min`, max `1440 min` | fleet contract |
| Presence offline | `90 s` | fleet contract |
| HTTP server idle | host `120 s`; web proxy `255 s` | Bun.serve settings |
| SQLite busy | `5,000 ms` | `configure-sqlite` |
| CLI login/refresh | `10,000 ms`; `host invite`/`retarget` `5,000 ms`; `enroll` `20,000 ms`; `promote` start `10,000 ms`; promote accept `90,000 ms`; doctor/health probe `3,000 ms`; update GitHub API/checksum `15,000 ms`, downloads `120,000 ms` | CLI |
| CLI fetch session wrapper | no overall timeout beyond the per-request `AbortSignal.timeout` passed by each command | CLI |
| Eval command | max `120,000 ms` | eval lab contract |
