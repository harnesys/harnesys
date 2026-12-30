---
title: "Knowledge, memory, and skills API"
order: 13
description: "REST endpoints for source knowledge indexing and search, org-wide knowledge search, text content search and replace, agent and org memory, and skills."
---

# Knowledge, memory, and skills API

Paths are relative to the API base (`/api` by default). Session authentication (`Authorization: Bearer <token>`) is required through the global guard. Controllers in this group take the organization from `/orgs/:orgId` (and reject a mismatching `X-Org-Id` header). They do not attach an extra organization guard; capabilities are checked by a few host-specific operations (noted below). Endpoints that resolve data on a particular surface host accept the optional `X-Surface-Host-Id` header. See [Knowledge](/knowledge/) for concepts and [Authentication](/api/auth/) for sessions.

## Knowledge sources and indexing

Each source has its own knowledge configuration. Settings default to `{ entireSource: false, backend: "fts", embedProvider: null, embedModel: null, watchEnabled: false }`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/sources/:sourceId/knowledge/settings` | — | `KnowledgeSettings` (`sourceId`, `entireSource`, `backend`: `fts` \| `vector`, `embedProvider`, `embedModel`, `watchEnabled`, `updatedAt`) |
| PUT | `/orgs/:orgId/sources/:sourceId/knowledge/settings` | Any of `entireSource`, `backend`, `embedProvider`, `embedModel`, `watchEnabled` | `KnowledgeSettings`; `embedProvider` and `embedModel` must both be set or both be null, otherwise validation fails |
| GET | `/orgs/:orgId/sources/:sourceId/knowledge/roots` | — | `KnowledgeRootRecord[]` (`sourceId`, `path`, `enabled`) |
| PUT | `/orgs/:orgId/sources/:sourceId/knowledge/roots` | `{ path, enabled? }` | `KnowledgeRootRecord` |
| DELETE | `/orgs/:orgId/sources/:sourceId/knowledge/roots` | Query `path` | `204` |
| GET | `/orgs/:orgId/sources/:sourceId/knowledge/files` | Query `status?` (`pending`/`indexed`/`skipped`/`error`) | `KnowledgeFileRecord[]` (`sourceId`, `uri`, `status`, `skipReason`, `mtimeMs`, `sizeBytes`, `contentHash`, `chunkCount`, `lastError`, `updatedAt`) |
| GET | `/orgs/:orgId/sources/:sourceId/knowledge/stats` | — | `{ chunkCount, filesByStatus: { pending, indexed, skipped, error } }` |
| GET | `/orgs/:orgId/sources/:sourceId/knowledge/index-state` | — | `KnowledgeIndexState` (`sourceId`, `status`: `idle`/`running`/`error`, `phase`, `processed`, `total`, `lastError`, `startedAt`, `finishedAt`, `currentUri?`, `stale?`) |
| POST | `/orgs/:orgId/sources/:sourceId/knowledge/reindex` | — | `KnowledgeIndexState` after starting a full reindex |
| POST | `/orgs/:orgId/sources/:sourceId/knowledge/cancel` | — | `KnowledgeIndexState` |
| GET | `/orgs/:orgId/sources/:sourceId/knowledge/search` | Query `query` (required), `limit?` (1–100) | `KnowledgeHit[]` (`id`, `title?`, `text`, `uri?`, `score?`) |
| GET | `/orgs/:orgId/knowledge/index-states` | — | `KnowledgeIndexState[]` for all sources in the org |
| GET | `/orgs/:orgId/knowledge/index-configs` | — | `KnowledgeSourceIndexConfig[]` (`sourceId`, `indexingEnabled`, `watchEnabled`) |
| GET | `/orgs/:orgId/knowledge/search` | Query `query` (required), `sourceId?`, `dir?` (≤1024), `limit?` (1–100); optional `X-Surface-Host-Id` header | `KnowledgeSearchResponse` (`hits[]` with `sourceId` and `sourceName`, `truncated`, `errors[]`) |

Root paths are relative to the source; `entireSource: true` indexes the whole source instead of listed roots. Vector backend requires a configured embedding provider/model. Knowledge index states are also published on the org event stream; see [Observability](/api/rest/observability/). Concepts and UI behavior are in [Indexing](/knowledge/indexing/), [Roots](/knowledge/roots/), and [Search](/knowledge/search/). File tree editing and general content endpoints are in [Workspace API](/api/rest/workspace/#content-files-on-a-source).

## Content search and replace

`ContentSearchController` searches file text across organization sources (optionally scoped by `sourceId` and `dir`) and can replace matches. It accepts `X-Surface-Host-Id` for host-local sources. Limits from the contract: query ≤200 chars, mask ≤200, dir ≤400, replacement ≤1000, limit 1–1000, matches per file 500, scanned file size 2 MB, line text 400 chars.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/content/search` | Query `q` (required, ≤200), `sourceId?`, `dir?`, `caseSensitive?` (`true`/`false`), `wholeWord?`, `regex?`, `mask?`, `limit?` | `ContentSearchResponse`: `fileCount`, `matchCount`, `files[]` (`sourceId`, `path`, `name`, `matches[]` with `line`, `column`, `text`, `start`, `end`), `truncated`, `errors[]` (`sourceId`, `sourceName`, `message`) |
| POST | `/orgs/:orgId/content/replace` | `q`, `replacement`; optional `sourceId`, `dir`, `caseSensitive`, `wholeWord`, `regex`, `mask`, `dryRun`, `targets[]` (`sourceId`, `path`, optional `line`, `column`, `matchText`) | `ContentReplaceResponse`: `fileCount`, `matchCount`, `files[]` (`sourceId`, `path`, `replaced`), `truncated`, `dryRun`, `errors[]` |

Use `dryRun: true` to preview replacements. `targets` restricts replacement to specific search matches (line/column/matchText) instead of every match. Search and replace behavior is described in [Search](/desk/search/) and [Files](/workspace/files/).

## Agent memory

Agent memory routes are scoped to an agent. Pins are short keyed notes; semantic facts have scope `session` or `long`. All write bodies validate text lengths (pins/semantic text 1–20000 chars; semantic keys ≤200).

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/agents/:agentId/pins` | — | `PinRecord[]` (`key`, `text`, `updatedAt`, `source`: `agent`/`human`) |
| PUT | `/orgs/:orgId/agents/:agentId/pins/:key` | `{ text }` (URL-decoded key) | `PinRecord` |
| DELETE | `/orgs/:orgId/agents/:agentId/pins/:key` | — | `204` |
| GET | `/orgs/:orgId/agents/:agentId/semantic` | Query `scope?` (`session`/`long`), `limit?` (1–500), `threadId?` | `MemoryRecord[]` (`id`, `scope`, `text`, `key?`, `source`: `agent`/`human`/`compaction`, timestamps, optional threadId, access info, archive/supersede fields, embedding model/state/error) |
| POST | `/orgs/:orgId/agents/:agentId/semantic` | `{ scope, text, key?, threadId? }` | `201` `MemoryRecord` |
| PATCH | `/orgs/:orgId/agents/:agentId/semantic/:id` | `{ text }` | `MemoryRecord` |
| DELETE | `/orgs/:orgId/agents/:agentId/semantic/:id` | — | `204` |
| POST | `/orgs/:orgId/agents/:agentId/semantic/:id/reindex` | — | `200` reindexed `MemoryRecord` |
| POST | `/orgs/:orgId/agents/:agentId/memory/reindex` | — | SSE stream: `reindex.progress`, `reindex.result`, or `error` (`{ message, errorCode? }`) |
| GET | `/orgs/:orgId/agents/:agentId/memory/promotions` | — | `PromotionFactRow[]` (`id`, `factId`, `text`, `createdAt`) pending promotion candidates |
| GET | `/orgs/:orgId/agents/:agentId/memory/traces` | Query `limit?` (1–500) | `MemoryTraceRow[]` (`factId`, `text`, `importance`, `verdict`: `promoted`/`dropped`/`fallback`, probability, threshold, model, reason, instructions, timestamps) |
| GET | `/orgs/:orgId/agents/:agentId/memory/retrievals` | Query `limit?` (1–500), `since?` | `MemoryRetrievalRow[]` (`kind`: `project`/`search`/`get`, queryHash, factId, score, similarity, rank, shown, threadId, runId, timestamps) |
| POST | `/orgs/:orgId/agents/:agentId/memory/promotions/:promotionId/approve` | — | `{ id, status: "approved" }` |
| POST | `/orgs/:orgId/agents/:agentId/memory/promotions/:promotionId/reject` | — | `{ id, status: "rejected" }` |

SSE responses use `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no` and periodic comment keep-alives. Agent memory concepts are in [Memory](/knowledge/agent-memory/).

## Organization memory

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/memory/status` | Query `agentId?` | `MemoryEmbeddingsStatus`: `embeddingsAvailable`, `embedding` or `null`, `embedPinned`, `indexing` stats, `decision` model or `null`, `decisionPinned`, `triage` (`rubric`, `guard`, `defaultRubric`, `pinned`), `lastPass` (`at`, `summary`) or `null` |
| GET | `/orgs/:orgId/memory/overview` | — | `MemoryOverviewAgentRow[]` (`agentId`, `agentName`, `crawled`, `consolidate`, `promote`, `reflect`, `promoteThreshold`, `longFacts`, `sessionFacts`, `pendingPromotions`, `lastTriageAt`) |
| POST | `/orgs/:orgId/memory/run` | — | SSE stream with `memorypass.progress` (`phase`: `start`/`agent`, `total?`, `agent?`) and `memorypass.result` (`{ at, summary, agents[] }`), or `error` |
| PUT | `/orgs/:orgId/memory/settings` | `embedModelId?` (nullable), `decisionModelId?` (nullable), `triageRubric?` (nullable, 20–4000 chars) | `200` `MemoryEmbeddingsStatus` |

Org memory settings pin the embedding and triage-decision models and optionally override the promotion rubric. When unset, the service resolves default models from configured providers. See [Org memory](/knowledge/org-memory/) and [Memory](/knowledge/memory/).

## Skills

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/skills` | — | `{ skills: OrgSkill[] }`; skill fields include `name`, `description`, `whenToUse?`, `origin` (`personal`/`org`/`system`/`host`/`source`/`plugin` with source/plugin details), `path?`, `installedFrom?`, `canDelete`, `canUpdate`, `loadable`, `updateAvailable?`, `lintWarnings?`; the caller's personal skills are included for user sessions only |
| GET | `/orgs/:orgId/me/skills` | — | `{ skills: OrgSkill[] }`; the signed-in user's personal skills only |
| POST | `/orgs/:orgId/me/skills` | `name`, `description`, `whenToUse` (≤500), `instructions`, `files?` (`[{ path, content }]`) | `201` `{ skill }` personal skill; writes supporting files when supplied |
| GET | `/orgs/:orgId/me/skills/:name` | — | `{ skill, instructions, files, version }` |
| PATCH | `/orgs/:orgId/me/skills/:name` | Any of `description`, `whenToUse`, `instructions`, `files`, `note` | `200` `{ skill, instructions, files, version }` |
| DELETE | `/orgs/:orgId/me/skills/:name` | — | `204` |
| GET | `/orgs/:orgId/skills/effective` | Query `agentId` (required) | `{ skills: EffectiveSkill[] }` with a `granted` flag |
| POST | `/orgs/:orgId/skills` | `name` (kebab-case `^[a-z0-9][a-z0-9-]*$`), `description`, `whenToUse` (≤500), `instructions`, `files?` (`[{ path, content }]`) | `201` `{ skill }`; writes supporting files when supplied |
| GET | `/orgs/:orgId/skills/:name` | — | `{ skill, instructions, files, version }` for an organization skill |
| PATCH | `/orgs/:orgId/skills/:name` | Any of `description`, `whenToUse` (≤500), `instructions`, `files` (`[{ path, content }]`), `note` | `200` `{ skill, instructions, files, version }`; lint-validated, saves a new version |
| GET | `/orgs/:orgId/skills/:name/versions` | — | `{ versions: OrgSkillVersionSummary[] }` |
| GET | `/orgs/:orgId/skills/:name/versions/:version` | — | `{ version: OrgSkillVersion }` with full instructions and files |
| GET | `/orgs/:orgId/skills/:name/diff` | Query `from`, `to` (version numbers) | `{ from, to, entries: [{ path, before, after }] }` |
| POST | `/orgs/:orgId/skills/:name/rollback` | `{ version, note? }` | `200` `{ skill, instructions, files, version }`; restores as a new `rollback` version |
| GET | `/orgs/:orgId/skill-proposals` | Query `status?` (`pending`/`approved`/`rejected`), `skillName?` | `{ proposals: SkillProposal[] }` |
| GET | `/orgs/:orgId/skill-proposals/:id` | — | `{ proposal }` with base snapshot, proposed fields, and decision fields |
| POST | `/orgs/:orgId/skill-proposals/:id/approve` | — | `200` `{ proposal }`; applies the update as a new version and records `appliedVersion` |
| POST | `/orgs/:orgId/skill-proposals/:id/reject` | `{ note? }` | `200` `{ proposal }`; records `decidedNote`, skill unchanged |
| POST | `/orgs/:orgId/skills/reload` | — | `{ skills: OrgSkill[] }` |
| DELETE | `/orgs/:orgId/skills/:name` | — | `204` |
| POST | `/orgs/:orgId/skills/discover` | `{ url, ref? (≤128) }` | `200` `{ revision, candidates[] (name, description, subPath, outsideContainer, invalidReason?), diagnostics[] (subPath, reason) }` |
| POST | `/orgs/:orgId/skills/install` | `{ url, ref?, revision, selections[] (1–50 subPaths) }` | `201` `{ installed: OrgSkill[], conflicts: string[] }` |
| POST | `/orgs/:orgId/skills/:name/update` | — | `200` updated skill response |
| GET | `/skills/search` | Query `q` (2–120 chars) | `SkillSearchResponse`: `results[]` (`source`, `skillId`, `name`, `installs`, `installUrl`, `isDuplicate?`), optional `degraded` and `hint` when the remote marketplace is unavailable |
| POST | `/host/system-skills/:name/restore` | Path `name`; session or local-ops ticket with `source.write` | `200` restore result for a host system skill |

`/skills/search` is not org-scoped and returns remote marketplace candidates; installation uses the org `discover`/`install` flow with a URL and revision. Skills behavior is documented in [Org skills](/skills/org/), [Marketplace](/skills/marketplace/), and [Host skills](/skills/hosts/).

## Errors

| Case | Status / code | Notes |
| --- | --- | --- |
| Missing/expired session | `401` | Global session guard |
| Invalid knowledge settings | `400` validation | `embedProvider` and `embedModel` must be paired |
| Missing root/query path or source | `400`/`404` | Root delete requires `path`; unknown source/agent fails in use case |
| Invalid skill name or repo payload | `400` validation | Kebab-case names, non-empty selectors, valid version refs |
| Search errors | Inline `errors[]` | Content and org knowledge search return per-source errors instead of failing the whole request |
| SSE job failure | `error` event | `{ message, errorCode? }`; stream closes after result or error |
