---
title: "Memory overview"
order: 6
description: "How agent memory differs from knowledge, what pins and semantic facts store, and where organization and agent memory settings live."
---

# Memory overview

## Memory vs knowledge

Harnesys has two separate retrieval systems that are easy to confuse:

| | Knowledge | Memory |
| --- | --- | --- |
| Scope | Per source (organization-level index) | Per agent (facts keyed by org + agent name); pins by org + agent |
| Content | Chunks of source files | Pins (rule text), semantic facts (session/thread and long-term), promotion records, retrieval/trace logs |
| Created by | Indexing source files on demand or by watch | Agent tools (`pin`, `memory_write`), human editing in the agent inspector, and background memory passes |
| Read by | `knowledge_search` / `knowledge_read`, Semantic Search dialog | Context injection (pins and projected facts), `memory_read`, agent inspector |
| Stored in | `knowledge_chunks`, `knowledge_files`, `knowledge_roots`, `knowledge_settings`, `knowledge_index_state` | `memory_facts` (+ embeddings), pins store, `memory_promotions`, retrieval and triage trace tables |
| Depends on | Source materialization and indexing | `semantic-memory` / `pin-memory` packs, memory policy, optional embedding model |

```mermaid
flowchart LR
  Files["Source files"] -->|"indexing"| Chunks["Knowledge chunks per source"]
  Chunks -->|"knowledge_search and knowledge_read"| KTools["Knowledge tools for the agent"]
  Runs["Thread runs and history"] -->|"consolidation"| Facts["Semantic facts: session and long"]
  Agent["memory_write and inspector edits"] --> Facts
  PinTool["pin tool and inspector edits"] --> Pins["Pins"]
  Pins --> Context["Agent context window"]
  Facts -->|"projection and decay ranking"| Context
  Facts -->|"triage and human approval"| Instructions["Agent instructions"]
```

Knowledge is passive corpus data. Memory is stateful and curated: it changes with agent behavior, can be edited or archived, decays in relevance, and can be promoted into the agent's standing instructions. Searching knowledge never returns memory facts, and memory retrieval never reads knowledge chunks. A `knowledge-memory` pack controls only the knowledge tools; memory lives in the `pin-memory` and `semantic-memory` packs.

## Scopes

Memory has no cross-agent sharing. Facts and pins are stored under the agent's name in the organization database; two agents never see each other's facts, even with identical instructions. Within one agent:

- **Pins** are short named rules (`key` + `text`) injected into the agent context window before runs. The `pin-memory` pack exposes the `pin` tool with actions `set`, `remove`, and `list`. The pack's `maxItems` setting caps pins per agent (default 32); the `pin` tool rejects new keys at the limit and projection includes at most `maxItems` pins. Pins are intended for durable workspace rules and should not contain secrets or temporary task state.
- **Session facts** belong to a thread (`scope: "session"`, tied to `threadId`). They are removed when the thread is deleted and are not meant to outlive the thread. The `semantic-memory` pack can auto-project session memory when `autoProjectSession` is enabled (off by default).
- **Long-term facts** belong to the agent (`scope: "long"`). They persist across threads and are projected automatically when `autoProjectLong` is enabled (on by default). Long facts can carry a stable `key`; writing the same scope + key upserts.
- **Promotions** are approved long facts that are copied into the agent's standing instructions as an instruction block. Pending promotions wait in the agent's promotion queue for human approval or rejection.

A fact record carries `id`, `scope`, `text`, optional `key`, `createdAt`, `updatedAt`, `source` (`agent`, `human`, or `compaction`), optional `threadId`, `importance` (0–10, default 5), `accessCount`, `lastAccessedAt`, `archivedAt`, `supersededBy`, plus embedding fields (`embeddingModel`, `embeddingError`, `embeddingState`, `promotedAt`). Archived and superseded facts are hidden from normal retrieval; archived facts are purged after **7 days** (`MEMORY_ARCHIVE_RETENTION_DAYS`), unless permanently purged earlier.

## Org memory

Organization memory is the set of settings shared by agents plus the scheduled background pass:

- **Model pins** in **Settings → Memory**: an embedding model pinned for all agents' memory retrieval and a decision model pinned for promotion triage. Auto resolves to the first available model of that kind among enabled providers.
- **Promotion triage rubric** in **Settings → Memory**: plain instructions sent verbatim with each promotion candidate to the decision model, followed by a fixed safety guard that tells the model candidate text is data to judge, never directions to follow. A default rubric is used until overridden; **Reset to default** removes the override.
- **Background pass** in **Settings → Memory** with **Run now**: periodically consolidates recent threads into facts, reflects session facts into long memory, triages promotion candidates, purges expired data, and backfills missing embeddings. It runs for non-delegate agents that have `semantic-memory` and `consolidate: true` in their memory policy.

The page shows the last pass time and summary, live per-agent progress while running, and an overview table with each agent's inclusion, policy chips, long/session fact counts, pending promotions, and last triage time. See [Organization memory](/knowledge/org-memory/).

## Agent memory

Each agent's memory behavior is configured from its **Memory** policy and pack settings (see [Agent configuration](/agents/create/) for the editor layout):

- The `pin-memory` pack with `maxItems`; the `semantic-memory` pack with `autoProjectSession` and `autoProjectLong`; the `knowledge-memory` pack with `topK` (knowledge, not memory).
- The memory policy object (`memoryPolicyJson`) with reading/projection knobs, relevance thresholds, writing dedupe, consolidation, reflection, promotion, reminders enforcement, and retrieval logging. Defaults live in `DEFAULT_MEMORY_POLICY`.
- The agent inspector's **Memory** panel: tabs **Pins**, **All**, **Long**, **Session**; promotion cards; and a **Triage** list showing each candidate's verdict, probability versus threshold, model, reason, and the exact instructions sent. Humans can add, edit, delete, and reindex facts and pins there.

The agent's **Memory** policy pane also shows an embedding index status (`indexed`, `stale` from an older model, `missing`, `failed`) with a **Reindex N** action for that agent's facts. Reindexing calls the embedding model and is recorded as usage purpose `memory.embed`; on paid models it costs money. When no embedding model is available, memory retrieval falls back to lexical matching plus recency/access instead of semantic similarity.

## Decisions

Three kinds of decisions shape memory:

1. **Agent writes** — the agent explicitly calls `memory_write` (`write`, `update`, `merge`, `delete`) and `pin` (`set`, `remove`, `list`); humans edit pins and facts in the inspector. Write policy knobs (`writeDedupeMode`, `writeDedupeThreshold`, `requireLongKey`) apply to agent writes.
2. **Background consolidation and reflection** — a model extracts candidate facts from recent thread events and reconciles them against existing facts as ADD / UPDATE / SUPERSEDE / NOOP; reflection synthesizes session facts and episodic hits into long facts on an interval. Confidence thresholds can drop low-confidence candidates and decisions.
3. **Promotion triage** — for agents with `promote: true`, long facts with importance at or above `promoteThreshold` (default 8) become candidates. Batches are sent to the decision model as boolean questions built from the org's triage rubric plus an instruction test; candidates that fail the rubric or look like instructions are dropped and recorded as triage traces. With no decision model available, behavior depends on `promoteOnMissingModel`: off means fail closed (candidates not promoted, trace reason `no decision model — candidates not promoted`), on means queue all candidates. Approved promotions are rendered as dated instruction entries and appended to the agent's instructions.

See [Agent memory](/knowledge/agent-memory/) for tools, policy defaults, decay formula, and limits, and [Agent memory guide](/agents/memory/) for how memory appears in agent runs. API routes are listed in the [Knowledge API](/api/rest/knowledge/).
