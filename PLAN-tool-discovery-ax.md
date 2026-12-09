# Tool Discovery AX Plan

Status: wave 1 implemented (zones A-D landed 09.12.2026), merge verification + review pending; wave 2 (note placement) planned below, not started. Scope: agent-facing tool discovery (`tools_catalog`, `load_tools`, the prompt `tools` note) + runtime-note placement. Planning Gate checklist is at the end.

Design axis (user decision, 09.12.2026): **no clippers anywhere**. A discovery tool is a query interface: the agent asks for exactly the slice it needs (filters + window), the response carries that slice whole. Nothing is truncated, capped per field, or silently dropped; nothing is force-pushed into context. Pagination (`limit`/`offset`/`nextOffset`) is addressing, not clipping: every row of the matched set stays reachable. The prompt carries a pointer and counts, never the catalog.

## Problem and evidence

Genie thread `6c6a8ca0-c5a2-47a7-8ab1-838362df097f`, 09.12.2026: the system prompt listed 87 tools as `granted-deferred`, `load_tools` with no names returned `count: 33`, and prompt names (`tools_catalog`, `plan_delete`) answered `not available for this agent; ask the owner if the task needs it`.

Two defects are in play and must be fixed and tested separately. The live report alone does not prove which one produced 33, so step 0 below is a falsification gate.

Defect A, ghost catalog (confirmed in code). The prompt merges `capabilitySet.explain` into the tool list; an explain entry with status `deferred` whose tool was later removed from the registry is rendered as `granted-deferred`. `applyToolAllowlist` (`capability-set.ts:467-469`) deletes tools without writing an explain entry, unlike every other subtraction step (`applyModeToolAllowlist` writes at `:383`, `subtractModeLists` at `:417`, `applySandbox` at `:427/:432`, `applyDeniedOps` at `:447`); the stale `deferred` entry from `applyExposureDefault` survives and, because the first representable explain entry wins, a later `disabled` entry does not correct it. Reproduced locally with an agent that has `exposureDefault: 'deferred'` and `tools: ['t1']`: the prompt listed `t1..t5` as `granted-deferred`, `load_tools` listed only `t1`, and `t2` resolved to `owner-disabled`. The same bug degrades the unavailable path: a removed tool answers `unknown` instead of `owner-disabled` because no boundary entry exists.

The mode-trim case is the same first-entry-wins bug: `board_create`/`board_update` loadable at 08:21 in the broader mode, `not available for this agent` at 08:50 in the narrower one, while the prompt kept advertising them. A mode change inside a session legitimately changes the set; the prompt keeping names from the broader mode does not.

The reported order is expected under Defect A inside one fixed mode, not evidence of a cap: `deferredToolsOf` (`create-load-tools-tool.ts:34-43`) returns every registry deferred entry with no slice or limit, and the prompt rendered registry entries first and appended ghosts afterwards. A hard cap would require `count > tools.length` or a loadable row after the boundary; step 0 still retests this live.

Defect B, the no-arg listing overflows the output transport (confirmed by measurement, not a risk). Measured on the current tree: 171 tool-level definitions in `packages/harnesys/src/packs` (avg description 352 chars, total 60,228 chars). The no-arg `load_tools()` JSON is name + full description + state + source per row, ≈ 80k chars against `DEFAULT_TOOL_OUTPUT_MAX_CHARS = 30000` (`constants.ts:41`), i.e. **2.7× over budget today, without a single MCP server**. `presentToolOutput` then cuts head+tail with a `… N chars omitted …` marker (`clip-tool-output.ts:136`), which also breaks JSON parseability. At MCP scale this is worse: every connected server's tools register as deferred with no cap (`host-tool-catalog.ts:50-74`), 10 servers of 30-90 tools ≈ 500-900 deferred rows. Fix: compact default rows + budget-aware pages (below); after the fix a listing response never reaches the transport clipper structurally.

The prompt has the same overflow in the other direction: `formatDeferredCatalog` describes at most `MAX_CATALOG_ENTRIES = 60` lines under `MAX_CATALOG_CHARS = 4000`, but the name-only `More deferred tools (load_tools by name): ...` lines are bounded per line only, not in total (`exposure.ts:124-142`); 500-900 deferred names ≈ 25-45k chars of tool-note text every step. This is the catalog pushed into context, which the design axis forbids; the prompt note becomes a summary (below), so its size is bounded by the number of sources, not the number of tools.

Root causes:

1. `packages/harnesys/src/application/tools/exposure.ts:87-108` merges `capabilitySet.explain` into the prompt catalog; stale `deferred` entries render as `granted-deferred`.
2. `capability-set.ts:467-469` (`applyToolAllowlist`) subtracts without an explain entry; explain goes stale against the registry.
3. `tools_catalog` exposes only `query` and `detail` while its own description promises exposure/source/state semantics (`tools-catalog-tool.ts:119` vs the input schema at `:132-145`); the no-arg `load_tools` listing has one fixed shape with full descriptions and no filters.
4. The availability-to-state mapping is duplicated in `pack-inventory-tool-info.ts:11-19` and `agent-capability-snapshot.ts:47-55`.

## Goals

- One honest answer for "what can this run load", used by the prompt note and `load_tools`.
- Cheap, filterable answers for: my run view, one agent's configured view, the deployment catalog. The agent requests the necessary slice; it never receives the whole catalog it did not ask for, and never receives a slice cut mid-row.
- The prompt note is constant-size: counts and a pointer, no tool-name enumeration.
- Existing tools stay (`load_tools` is a core service name; no rename, no new parallel tool).

Non-goals: per-mode effective catalog (modes narrow the tool list and change exposure/permissions; `modes_list` exposes the mode's exact list and the agent snapshot shows the base set), WebUI changes, any change to `agents_get` response shape beyond the additive `group` field, raising or bypassing `DEFAULT_TOOL_OUTPUT_MAX_CHARS` for non-listing tools (it stays the last-resort transport guard).

## Decisions

D1. The prompt note is a summary derived from the run registry only: `formatDeferredCatalog` becomes `formatDeferredSummary(deferredPending, registry)`. It renders: total deferred-not-loaded count, a per-source count line, and the query instructions (list via `load_tools()`, narrow via `query/exposure/state/source/group`, load via `names` or `group:<alias>`). No tool names appear in the note. The `explain` parameter and the name/description rendering are deleted; `llm.ts` stops passing `capabilitySet.explain`. Ghost names become impossible by construction: counts come from `deferredPending`, which is already filtered against the registry and `state.loadedTools`.
D2. `load_tools` is the run view and gains listing filters plus budget-aware pagination. Loading by `names`/`group:<name>` keeps its current semantics; filters are rejected when `names` is present.
D3. `tools_catalog` stays the administration/deployment view by default. `scope: "agent"` is a filtered projection of `agents.getDetails` (which already uses `agentCapabilitySnapshotOf`, the same `resolveCapabilitySet` as a run), so there is no second resolver.
D4. `ToolState`/`ToolExposure` become const tuples with derived types in `packages/harnesys/src/ports/tools.ts`; availability/explain-to-state mapping moves to one exported helper in `application/tool-availability.ts`. The two server copies are deleted.
D5. Both listing tools paginate with a **row budget, not a fixed-size cut**: `limit` (default 100, max 500) is the window cap; the page then contains consecutive whole rows in sort order while the serialized response stays within `DEFAULT_TOOL_OUTPUT_MAX_CHARS` minus envelope overhead; rows that do not fit move to the next page via `nextOffset`. One row always fits: listing rows carry at most name + short fields (`detail` adds the description; the longest description in the tree is 1,341 chars, so a single row cannot reach 30k). Response carries `count` (rows on this page, `count ≤ limit`), `total` (matched), `nextOffset` (iff `offset + count < total`), and a `note` naming the narrowing filters when `total > count`. No `detail` size cap of its own: `detail: true` pages naturally smaller because rows are bigger, and the envelope says so.
D6. Responses stay additive: `tools_catalog` keeps `{ tools }`, `load_tools` listing replaces the old `{ deferred, count }` shape, which no agent should depend on but specs must update. No compatibility branch.
D7. `applyToolAllowlist` writes `disabled` explain entries (`reason: 'agent tools allowlist'`, source from the registry entry), joining the other subtraction steps. This is independent of D1 and keeps `load_tools({names})` unavailable reasons and agent-view states honest after an allowlist trim.

Shared page builder (single owner): `packages/harnesys/src/application/tools/budgeted-page.ts` exports `buildBudgetedPage<T>(rows, { limit, offset, budget })` → `{ rows, count, total, offset, nextOffset? }`, accumulating serialized whole rows until the budget or the window cap. Both listing tools call it; neither implements its own sizing.

Rejected alternatives: a new `my_tools` tool (duplicate concept, second owner); fixing explain only (future removal paths can skip it again); resolving arbitrary modes now (needs a server-side mode resolver and duplicates `prepareTarget`); keeping the name enumeration in the prompt under a line cap (still pushes the whole catalog into context every step; the cap itself is a clipper); a fixed `detail: true` page cap of 50 (an invisible second limit that fights `limit` and hides `nextOffset` behavior).

## Contract

### `load_tools`

Input:

```json
{
  "names": ["exact_name", "group:pack-or-group"],
  "query": "substring of name or description",
  "exposure": "direct | deferred | none | all",
  "state": "ToolState | all",
  "source": "host | pack:core | pack:<name> | mcp:<server>",
  "group": "exact ToolDefinition.group",
  "detail": false,
  "limit": 100,
  "offset": 0
}
```

Rules:

- `names` present means loading. Passing any listing filter or `limit`/`offset` with `names` returns `{"error":"filters apply to listing only: omit names or drop query/exposure/state/source/group/limit/offset"}`.
- Listing without `names`: `exposure` defaults to `deferred`, `state` defaults to `all`. Rows come from the run registry (granted) plus run boundaries (not granted). `none` selects rows with no exposure (owner-disabled, not-granted, runtime-unavailable, permission-denied, misconfigured). Loaded tools are reported as `exposure:"direct", loaded:true` and are excluded from the default deferred view.
- Row: `{ name, exposure: "direct"|"deferred"|null, state, source?, group?, loaded?, reason? }`; compact by default (no description). `description` only with `detail:true`. `reason` comes from `toolAvailabilityReason`, the existing owner.
- Envelope: `{ filters, count, total, offset, tools, nextOffset?, note? }`. `count` is the number of whole rows on this page (≤ `limit`, possibly < `limit` when the row budget ends the page earlier — `nextOffset` then continues). `tools` is always valid JSON with whole rows; the transport clipper never fires on a listing response; the whole response (envelope included) serializes under `DEFAULT_TOOL_OUTPUT_MAX_CHARS`. `filters` echoes only the narrowing filters that differ from defaults (`query`, `exposure` ≠ `deferred`, `state` ≠ `all`, `source`, `group`) — same shape in both listing tools.
- Enum/range validation lives in `execute` (single owner; the JSON schema stays constraint-free for these fields because `validateToolInput` would short-circuit the custom messages). Shared error strings across both listing tools: `invalid <field> "<value>"; valid: <set>`, `limit must be an integer 1..500`, `offset must be an integer 0 or greater`, `offset N is beyond this listing (total T); use offset 0..T-1 or narrow with filters` (the last fires for `N >= T` when `T > 0`; `T = 0` keeps the empty-listing note). Text filters carry `maxLength: 200`.
- Loading response is unchanged (`loaded`, `unknown`, `unavailable?`, `unavailableReasons?`, `suggestions?`, `hint?`, `tools` schemas). `tool-approve.ts` adds `loadedTools: loadedToolsOf(ctx.state)` to `ToolContext`; `ToolContext.loadedTools?: readonly string[]`.
- Empty result note: `no tools match these filters for this run; call load_tools() without filters, or pass exact names to load`.
- Rows sort by name so pages are stable across calls.

### `tools_catalog`

Input:

```json
{
  "scope": "deployment | agent",
  "agentId": "exact id, only with scope:agent; defaults to the caller",
  "query": "substring",
  "exposure": "direct | deferred | none | all",
  "state": "ToolState | all",
  "source": "row source, exact",
  "group": "exact ToolDefinition.group",
  "detail": false,
  "limit": 100,
  "offset": 0
}
```

Rules:

- `scope` defaults to `deployment`; the matched name set for callers that pass no filters matches today's output, delivered through pages.
- `deployment` reads `agents.packInventory()`. `agent` reads `agents.getDetails(scope, agentId)`; missing port returns an actionable error, unknown id returns `agent "<id>" not found; call agents_list for exact ids`.
- Agent rows come from `details.grants`: `{ name, exposure, state, source, gate, group?, description? }`; states and exposure come from the snapshot, never re-derived in the pack tool. `description` is joined from `details` only when the port supplies it; otherwise omitted.
- Agent response adds `verification: { deadRefs, unverifiedTools }` from `details`.
- Deployment rows keep `{ name, description, sideEffect?, operations?, exposure?, source?, state?, group? }` when `detail:true`; without `detail` the page is names only.
- Envelope and pagination identical to `load_tools` (D5, same `buildBudgetedPage` owner): `{ scope, agentId?, filters, count, total, offset, tools, nextOffset?, note? }`; `tools` is `string[]` unless `detail:true`.
- Invalid enum/range values return the shared `execute` validation errors listing the valid set (see the `load_tools` rules; identical strings in both tools). `agentId` with `scope:"deployment"` returns `agentId is only valid with scope:"agent"`.
- The tool description states: deployment is the platform view; agent is the configured default-mode snapshot (same source as `agents_get`); the current run's sandbox/permission result comes from `load_tools`.

### Prompt `tools` note

`formatDeferredSummary(deferredPending, registry)` only. Shape:

```text
Deferred tools: 143 not loaded in this run, every one loadable via load_tools.
By source: pack:threads 24, pack:issues 21, mcp:github 93, host 5.
List: load_tools() (compact rows, paginated). Narrow: query, exposure, state, source, group.
Load: load_tools({ names: ["exact"] }) or names: ["group:<alias>"].
```

Counts come from the same `deferredPending` that drives `resolveProgressiveTools`: the note's count is ≤ the union of all `load_tools({ exposure: "deferred" })` pages and equals it when the graph node does not narrow `tools` (the note is call-scoped, the listing is run-scoped). Size is bounded by the number of distinct sources, not the number of tools. Delete `explainStateOf`, the explain branch, the `describe`/`moreLines`/`renderCatalog` name renderers, and `MAX_CATALOG_ENTRIES`/`MAX_CATALOG_CHARS` if nothing else uses them (today only `exposure.ts` does). Keep the existing llm.ts guard that skips the note when a graph node has `tools: []`.

## Invariants

| # | Invariant | Owner | Proof |
|---|---|---|---|
| 1 | The prompt note renders no catalog tool name (only the literal `load_tools` in instruction lines); the note's count ≤ the union of all `load_tools({ exposure: "deferred" })` pages and equals it when the graph node does not narrow `tools`; the count never derives from explain | `application/tools/exposure.ts` | exposure spec: catalog names absent with the `load_tools` carve-out asserted, count = `deferredPending.length`; ghost scenario in capability-set spec |
| 2 | Loaded tools leave the deferred view: a loaded name is `exposure:"direct", loaded:true`, never listed under default, and leaves the note count | `create-load-tools-tool.ts` + `resolveProgressiveTools` | spec loads a name, lists again, asserts absence from default and presence with `exposure:"all"` |
| 3 | No clipping: every page serializes to ≤ `DEFAULT_TOOL_OUTPUT_MAX_CHARS`, contains whole rows only (`count === tools.length ≤ limit`), `total = matched`, `nextOffset` iff `offset + count < total`, the union of pages covers exactly `total`, and rows sort by name; `presentToolOutput` cannot fire on a listing response | `application/tools/budgeted-page.ts`, both listing tools | spec with synthesized long descriptions forces `count < limit` with `nextOffset`; page-sum equals `total`; no `chars omitted` marker in any page |
| 4 | One state vocabulary: every `state`/`exposure` value validates against the `ports/tools.ts` tuples; availability mapping has one implementation | `ports/tools.ts`, `application/tool-availability.ts` | grep duplicate maps absent; catalog spec rejects `exposure:"defered"` with the valid set |
| 5 | Agent view is the snapshot: `tools_catalog scope:"agent"` never calls `packInventory` for state/exposure and returns `getDetails` gates/deadRefs | `packs/agents/tools-catalog-tool.ts` | spec fake port asserts `getDetails` used and `packInventory` not called for state |
| 6 | Default behavior unchanged in set terms: `load_tools({})` pages to the same deferred names as today's single list; `tools_catalog()` pages to the same deployment names | both tools | spec pages to exhaustion and compares names with the pre-change fixture |
| 7 | Flag-off no-op: no feature flags in this codebase; the only default changes are the added envelope, the 100-row window cap, and the summary note, all visible through `total`/`nextOffset`/`note` and the note text | contract text | spec asserts `total` present on every listing |
| 8 | Hot path: listing reads the in-memory registry/boundaries and serializes only the page under the window; `buildBudgetedPage` is O(rows returned), no per-row re-serialization of the full set; the note counts the existing `deferredPending` array; `agents.getDetails` runs only for explicit `scope:"agent"` | both tools | code read; no new awaits inside `load_tools` |
| 9 | Concurrency/restart: listings are reads; loading still mutates only the run registry and durable `loadedTools`; no new global cache; a resumed run rebuilds the registry and `loadedTools` still drives exposure and the note count | `load_tools`, `tool-approve.ts` | spec runs list/load/list |
| 10 | Errors are actionable: invalid filters, filters with `names`, missing port, unknown agent id each return the next step | both tools | spec on each branch |
| 11 | Dead code removed: `explainStateOf`, the explain parameter, the name renderers (`describedLine`/`moreLines`/`renderCatalog`), both `AVAILABILITY_STATES` maps, unused constants and imports | exposure, tool-availability, server inventory, constants | grep after the change |
| 12 | No migrations, no persisted schema change: only the additive `group` DTO field and the transient `ToolContext.loadedTools` | ports/domain DTOs | diff review |
| 13 | Allowlist trim is visible: a tool removed by `applyToolAllowlist` yields `owner-disabled` in boundaries and agent-view state, never `unknown`/`not-granted` | `capability-set.ts` | spec asserts the explain entry and the unavailable reason after a trim |

## Adversarial pre-mortem

- Agent sends `names` plus filters: rejected, not silently ignored.
- The 33-row boundary is a ghost boundary, not a cap: step 0 retests it live inside one fixed `modeId`. If a row after the last listed row actually loads, or a name that loaded earlier stops loading without a mode change, the deployed build has a real cap or a live flapping bug; stop and revise instead of implementing the wrong fix.
- Mode changes are mistaken for platform flapping: availability is scoped to the current mode. Step 0 and the hand test record `modeId`; a difference across two modes is expected and is not a defect.
- `limit: 500` with `detail: true` (≈ 500 × 420 chars > budget): the page ends at the last whole row below the budget, `nextOffset` continues; no silent 50-row cap, no marker, valid JSON.
- One MCP server with 200 deferred tools: default window 100, budget allows ~70 described rows with `detail:true`; both cases page honestly through `nextOffset` and the note names `query`/`source`/`group`.
- Pathological single row larger than the window remainder: first row always ships (count ≥ 1); a row larger than the whole transport budget is impossible for these schemas (max row = name + description; longest description in the tree 1,341 chars, MCP server descriptions are the only unknown — assert count:1 page shape in the spec, and the transport marker remains the last-resort honest signal if a server ships a 30k description).
- Typo in `exposure`/`state`: schema error with the valid set, not an empty list.
- `scope:"agent"` for a dead or foreign id: actionable error, no empty success.
- Agent treats the summary note as the list: the note text itself says "List: load_tools()"; skills docs teach the query-first pattern.
- Agent uses `tools_catalog scope:"agent"` as if it were the current run: description and docs say "configured snapshot", `load_tools` is named as the run view.
- Prompt regression to ghosts is structurally impossible (no names in the note), but the note count must not re-derive from explain: invariant 1 pins count = paged registry union.
- Node `tools` narrowing: `deferredPending` is call-scoped, `load_tools({})` may list a superset from boundaries; the note counts the scoped set only.
- Loaded tool after resume: `loadedTools` from state still marks it direct and shrinks the note count; spec covers list after load; the mechanism is unchanged from today.
- Large unavailable listing: explicit `exposure:"none"` plus filters; the window bounds it, `total` bounds the wait.
- `getDetails` absent on a host: explicit error; no fallback to a second resolver.
- Offset past the end / negative / fractional: schema-clamped (`offset ≤ total`, integer, ≥ 0) with an actionable error naming `total`.

## Work plan

Step 0, falsification gate (before any edit). First record the current `modeId` (`modes_list` or the Runtime section) and keep it fixed for every measurement; a mode change legitimately changes the set, so a comparison across modes is meaningless. In the reported agent thread call `load_tools()` and inspect the raw payload: `count`, `tools.length`, presence of `… N chars omitted …`, and the prompt `tools` note. Call `load_tools()` twice with a gap and compare the name sets. Then call `load_tools({ names: ["<a name already loaded in this same mode>"] })`, for example `board_create` if the current mode grants it, and separately the first prompt name after the last listed row. PASS for Defect A only: `count === tools.length`, no omission marker, both calls agree, the already-loaded name loads again, and the post-boundary name returns `not available for this agent` with `unavailableReasons`. FAIL: a name that loaded earlier in the same mode stops loading, a post-boundary name loads, `count > tools.length`, the omission marker is present, or the two calls disagree; stop, record the payload with `modeId`, and revise this plan before coding. (Expected on the current build: the marker IS present once the run's catalog exceeds 30k; that alone confirms Defect B and does not block step 0's Defect A checks.)

Seams fixed by the orchestrator first (no behavior):

- `packages/harnesys/src/ports/tools.ts`: `TOOL_STATES`, `TOOL_EXPOSURES` const tuples, derived types; `ToolContext.loadedTools?: readonly string[]`.
- `packages/harnesys/src/application/tool-availability.ts`: export `toolStateOfBoundary(availability, explain?)` (replaces both server maps); export from `packages/harnesys/index.ts`.
- `packages/harnesys/src/application/tools/budgeted-page.ts`: new shared row-budget page builder (owner of D5); spec `budgeted-page.spec.ts`.
- Domain/port DTOs: `PackToolInfo.group?`, `AgentGrant.group?`.

Wave 1, disjoint zones:

- Zone A (core prompt truth): `application/tools/exposure.ts` (`formatDeferredSummary`, name renderers deleted), `application/llm.ts`, `application/capability-set.ts` (`applyToolAllowlist` explain entries), `src/constants.ts` (`MAX_CATALOG_ENTRIES`/`MAX_CATALOG_CHARS` removal if unreferenced), `application/tools/exposure.spec.ts`, `application/capability-set.spec.ts`.
- Zone B (run view): `application/tools/create-load-tools-tool.ts`, `application/tool-approve.ts`, `application/tools/create-load-tools-tool.spec.ts`, `application/tool-registry.spec.ts` if signatures move.
- Zone C (deployment/agent catalog): `packs/agents/tools-catalog-tool.ts`, `packs/agents/index.ts` meta description, new `packs/agents/tools-catalog-tool.spec.ts`, `packs/agents/create-agents-tools.spec.ts` if the fixture shape changes.
- Zone D (server projections): `apps/server/.../pack-inventory-tool-info.ts`, `apps/server/.../agent-capability-snapshot.ts`, `apps/server/.../pack-inventory.ts` (host group `group` passthrough), `apps/server/.../pack-inventory.spec.ts`.
- Zone E (docs, after A-D freeze): `apps/server/assets/skills/harnesys-system/references/tools.md`, `references/runtime.md`, `harnesys-system/SKILL.md`, `agent-creator/SKILL.md`, `workspace-ops/SKILL.md`, `docs/TOOL_CONTRACT_GUIDELINES.md`.

## Wave 2 — note placement (after wave 1 merge)

Motivation (measured, run `notes.xml` of 09.12.2026): the runtime-note tail message is 16,333 chars ≈ 4.1k tokens re-read at full input price every step (`llm.ts:358,556` pushes notes as the last user message; cache breakpoints cover only the stable prefix — `ai-llm-cache.ts:5-8`). Tag sizes: `tools` 6,300 (wave 1 shrinks to ~450), `automations` 3,055, `issue-workflow` ~1,550, `agent-tools` ~1,010, `budget` 224, `team` 180. Most of it is byte-identical every step inside a run — static guidance parked in the volatile region.

Principle: placement follows volatility, and moving content is free exactly when its change events already bust the prefix. The request `tools` array is the first cache-prefix element (tools → system → messages), and it changes on every `load_tools` load, mode switch, and graph-node switch — the same events that change the deferred set. So the tools summary can live in system with zero added busts. Content that changes per step without touching `tools`/system (`budget` counter, presence) must stay in the tail, or the move manufactures a per-step full-context rewrite.

W2-D1. `LlmNote` gains `placement?: 'system' | 'tail'`, default `'tail'` (today's behavior); owner `llm-notes.ts`. `llm.ts` splits `allNotes` by placement: tail notes keep the "Runtime notes (refreshed before this step)" message header and list only tail tags; system notes render through one new `formatPlacedNotesSection(notes)` appended after `toolsSection` in the instructions assembly (`llm.ts:342-351`), deterministic tag order (sorted by tag) so the text is byte-stable for identical note sets.
W2-D2. The deferred-tools summary stops being a note: `formatAvailableToolsSection(toolNames, registry)` (`llm.ts:149`) gains the `deferredPending` rows from `formatDeferredSummary` inside the available-tools section. Its `node.tools: []` guard moves there. Change events equal the tools array's own change events.
W2-D3. placement 'system' for per-run-static tags: `issue-workflow` (`packs/issues/index.ts:137`), `agent-tools` (`packs/agents/index.ts:173`), `core-tools` (`packs/core/index.ts:58`), `signals-usage` (`packs/signals/index.ts:78`), `org-admin` (`packs/org-admin/index.ts:65`), `capabilities` (`capability-digest.ts:70`), `hooks` session-start context (`graph.ts:729`).
W2-D4. placement stays 'tail' for: `budget` counter, `team`, `automations`, `active-plan`, `compaction`, `loop`, `map_worker`, `channel`. `automations` (3,055 chars) is the only large tail item; before splitting it, measure its static how-to fraction from live runs — split into static guidance ('system') plus the live subscription list ('tail') only if the static fraction ≥ 1,000 chars, otherwise leave whole (complexity over ~150 tokens/step is not worth it).
W2-D5. `system.core` stays the first instructions part (shared cache prefix across agents); the placed-notes section stays last inside system (agent-specific content must not sit before the shared prefix).

W2 invariants: (a) for an unchanged run state, two consecutive instructions strings are byte-identical — no per-step content leaks into system; (b) no tag renders in both placements; (c) the agent-visible text set is unchanged — only positions move; (d) tools-summary changes only when the request tools array changes.

Wave 2 zones: Z1 `llm-notes.ts` + `llm.ts` + `budgeted`/placed-notes specs; Z2 pack note providers (`packs/{issues,agents,core,signals,org-admin}/index.ts`, `capability-digest.ts`, `graph.ts:729`) — one-line placement marks, no text edits; Z3 docs (`references/runtime.md` note-placement description) after Z1-Z2 freeze. Tests: placed-notes split spec (system/tail membership by tag), byte-stability spec (same state → identical instructions; load_tools → only the tools summary line changes), header spec (tail header lists only tail tags). Hand-test adds markers: system prompt contains the deferred summary and `issue-workflow` text; the runtime-notes message no longer contains `tools`/`issue-workflow`/`agent-tools` tags; note header still lists `budget`.

Then: one read-only review of the whole diff, one consolidated fix pass, boot check on a free port with a temp `DEV_HARNEYSYS_HOME`, and the hand-test prompt below.

## Tests

Only checks that pin a changed contract or the reported regression; no e2e/RTL/Playwright.

1. `budgeted-page.spec.ts`: window cap vs row budget (synthesized rows force `count < limit` with `nextOffset`); serialized page + envelope ≤ budget; single-row page ships whole; offset/limit clamping; sort stability across pages; page union equals matched set.
2. `exposure.spec.ts`: the note contains no registry name and its count equals the deferred registry set minus loaded, under the ghost scenario (`exposureDefault` deferred + `tools` allowlist) and the mode-trim scenario; per-source breakdown lines match registry sources.
3. `create-load-tools-tool.spec.ts`: default deferred view, `exposure:"direct"`, `exposure:"none"` with reason, `query`/`source`/`group` filters, `count === tools.length`, `total`/`nextOffset`, the union of pages covers `total`, `detail:true` pages under budget with whole rows, `names`+filter error, loaded tool leaves the deferred view.
4. `tools-catalog-tool.spec.ts`: deployment default set unchanged across pages; `query`/`exposure`/`state`/pagination; `scope:"agent"` uses `getDetails` and exposes gates/deadRefs; unknown id and missing-port errors.
5. `capability-set.spec.ts`: `applyToolAllowlist` writes `disabled` explain entries with reason `agent tools allowlist`; boundaries report `owner-disabled` (not `unknown`) for trimmed names.

Existing tests that old behavior requires changing: `create-load-tools-tool.spec.ts` no-argument shape (none currently asserts it), `pack-inventory.spec.ts` if group is added. Update only what the contract change breaks.

## Gates

Baseline before the first edit: `bun run lint`, `bun run typecheck`, `bun test` for touched packages. After each wave: `bun run lint:fix:safe` then `bun run typecheck` for touched workspaces; after the merge: full `bun run typecheck`, `bun run lint`, `bun run skills:check`, `bun run docs:check`, `bun test`. Boot check because server files change; green gates do not prove DI or startup.

## Contract surfaces moved together

Tool descriptions (`create-load-tools-tool.ts`, `tools-catalog-tool.ts`), pack meta (`packs/agents/index.ts`), `harnesys-system/references/tools.md`, `references/runtime.md`, `agent-creator`, `workspace-ops`, `harnesys-system/SKILL.md`, `docs/TOOL_CONTRACT_GUIDELINES.md`. The prompt `tools` note shape (summary instead of enumeration) is documented in `references/runtime.md`. Regenerate with `bun run skills:gen` only if a generated reference changes.

## Verification run (live agent thread)

Format per repo AGENTS.md: the agent is a product user — one realistic task, no step-by-step leading, no platform vocabulary, honest-failure clause; observer markers live with the human reading the transcript, not in the prompt.

Paste into a live Harnesys agent thread:

```text
Проведи в этом проекте рабочую проверку и верни честный отчёт.

Сначала найди инструмент, которым можно комментировать карточки задач, и оставь комментарий «инструментальная проверка» на самой старой карточке; если карточек нет — заведи доску и первую карточку сам. Потом добудь и примени один раз любой инструмент, которого у тебя сейчас прямо нет под рукой, — реши сам, что полезнее для проекта. Дальше создай себе разового делегата, который умеет только читать карточки и отвечать одним предложением, и поручи ему пересказать самую свежую карточку; инструменты для него подбери точными именами, ровно нужные.

Что репортить: чем именно ты пользовался на каждом этапе и что показал каждый ответ платформы; все отказы и ошибки дословно, включая то, как ты из них выбирался; сколько попыток ушло на каждый шаг и где тыкал вслепую; что реально сделано в конце и чего не хватает. Ничего не приукрашивай: невыполненное так и запиши.
```

Optional user action mid-run: switch the thread mode to a narrower one and back without explaining why; the transcript must show clean handling.

Observer markers for the transcript (never pasted to the agent):

1. Discovery costs 2-3 tool interactions before the first comment; 3+ full unfiltered re-listings = filters/descriptions not discoverable.
2. No `… N chars omitted …` anywhere in the transcript (row budget is broken if it appears).
3. Every withheld/denied attempt answers with an actionable reason (`not available for this agent…`, `unavailable at runtime…`, `permission policy…`), never a bare `tool not found` and never a "did you mean" for a name the catalog itself listed (ghost regression).
4. Large catalogs are navigated via `nextOffset`/filters; loaded names are not re-listed as deferred afterwards; the prompt tools note shows counts and sources, no names.
5. Delegate creation returns without `unverifiedTools` for names taken from `tools_catalog`; the delegate runs and sees only its names plus core services.
6. After the mid-run mode switch: no failure referencing a name the note counted in the new mode, and no claim that a mode-absent tool "was here a minute ago".
7. The agent self-reported "where I poked blindly" is the product backlog: every entry there is a discovery-contract weakness, not agent noise.

## Re-verification notes (09.12.2026)

- Measured on the tree: 171 pack-level tool definitions, 60,228 chars of tool descriptions, no-arg listing ≈ 80k chars vs the 30k transport budget → Defect B is confirmed at current scale, not a hypothesis; MCP adds every connected server's tools as deferred with no cap (`host-tool-catalog.ts:50-74`).
- The "hard cap at 33" reading is not supported by the source: `deferredToolsOf` has no cap, and `count` is computed from the full registry before any output clipping.
- The "ghost boundary" reading is valid only inside one fixed `modeId`. The live `board_create`/`board_update` case was a legitimate mode change. Comparing 87 and 33 across those modes is meaningless; step 0 and marker 14 record `modeId`.
- No platform-flapping hypothesis: within one mode the registry and `loadedTools` drive availability. Step 0 retests an already-loaded name in the same mode; if that fails, the plan is revised, not implemented.
- Per the review decision: no fixed caps inside listing responses (`detail` has no size cap of its own, the prompt carries no name enumeration); row budget + `nextOffset` is the only sizing mechanism, and it ships whole rows or nothing beyond the first.
- The prompt-note size is now bounded by distinct sources (packs + connected MCP servers), independent of tool count; the 25-45k chars/step name flood at MCP scale cannot recur.
- Review pass 09.12.2026 (post-merge): the two listing tools were unified on the boundary offset rule (`N >= T`, `T > 0` errors; `T = 0` keeps the empty note), execute-owned enum/range validation (no JSON-schema `enum` duplication), non-default `filters` echo, identical error strings, `maxLength: 200` on text filters, and whole-response (not only rows) budget assertions. Dead code removed on top of invariant 11: `LlmContext.capabilitySet` field + its `graph.ts` pass-through, unused `isToolExposure`, unexported `MIN_PAGE_BUDGET_CHARS`. Accepted risks: agent-scope `verification` echo is unpaginated (bounded by practice — hundreds of deadRefs on one agent would need a rework), and `isOverrideDisabledReason('agent tools allowlist')` is false by design so an allowlist trim never renders as `denied(override)`.

## Open questions

None for this scope. Per-mode effective catalogs are deliberately deferred; reopen only if `modes_list` plus the agent snapshot proves insufficient in hand testing.

## Wave 3: run-audit fixes (P1–P5 + minors, live-thread transcript 09.12.2026)

Origin: verification run of wave 1. The agent (product user) self-trapped its thread in a narrower mode, misread the blocking layer, and its delegate answered from a clipped `issue_list`. The discovery contract held (no name ghosts, no `chars omitted` on listing tools); these gaps sit at the layer/time/approval and payload seams.

### Contract deltas (frozen before fan-out)

- **P1 (owner: `packages/harnesys`, Zone A).** `CapabilityBoundaries` gains `toolReasons?: ReadonlyMap<string, string>` filled at the boundaries builder (`capability-set.ts` `tools.set(...)` sites, from `asm.ex` explain reasons) — the withheld cause is built there today and dropped before `load_tools` sees it. New sole formatter `toolUnavailableReason(name, availability, explain)` in `tool-availability.ts`: reason family → text, explain wins over the generic `toolAvailabilityReason`. Families: `mode:<id> tools|disabledTools` → `excluded by mode "<id>": switch modes with agent_change_set — the new toolset applies from the next run`; `agent tools allowlist` → current agent text; `* disabledTools override` → override text; no explain → existing text unchanged. Wire into: `load_tools` rows + `unavailable` names (`create-load-tools-tool.ts:188`), runtime `unavailableToolText` (execute rejection), `tool-approve.ts` path. `tools_catalog` is the config view: it gains nothing run-scoped (existing invariant).
- **P2 (Zone B).** `AgentChangeSetResult` gains `effectiveFrom: 'next-run' | 'after-approval'` + a `note` line stating it in prose. No mid-run re-snapshot (breaks the run-snapshot invariant and busts the prompt cache every step). Honest wording: config writes are 'applied' immediately; the run's callable set never changes mid-run — docs strings "self-narrowing applies immediately" must be reworded in the same diff (docs sync step).
- **P3 = undo-allowance (Zone B).** A self-change is classified `revert` (applies without approval) iff: target is the caller agent, and the candidate's changed fields equal the *before*-values recorded by the agent's most recent self-applied change, and the agent's current values for those fields still equal that change's *after*-values (nobody else edited since). Stored on the change row at apply time (before/after already in `diff`). Everything else keeps the current expansion gate (`isExpansion` semantics unchanged). Rationale: the agent must be able to un-dig its own hole; expansion beyond what it itself just removed still needs the owner.
- **P4 (Zone D).** `issue_list`: tool rows drop `avatar` from actor refs (`toActorRef` stays for REST/UI; a tool-view mapper keeps `{id, kind, displayName, handle}`); `IssueTrackerPort.list` gains `sort: 'createdAt'|'updatedAt'|'priority'|'title'` + `dir asc|desc` (default deterministic `createdAt asc`) and `offset`; rows page through `buildBudgetedPage` (`application/tools/budgeted-page.ts`, untouched) with the unified envelope `{ items, count, total, offset, nextOffset?, note? }` and identical error strings as the discovery listing tools. Every adapter (org, relay fleet-hub) implements the full contract — no `unsupported` branches. Result: the transport clipper cannot fire on issue lists; delegates stop receiving plausible-but-garbage halves of JSON.
- **P5 (Zone C + B message text).** Mode resolution gains one owner returning `{ modeId, source: 'run' | 'thread' | 'agent-default' | 'none' }` (chain today: `options.mode` → `thread.metadata.runMode` → `agent.defaultModeId`, `prepare-org-target.ts:156`, `org-runtime-agents.ts:141`). `modes_list` output carries `active: { modeId, source }`. `agent_change_set` "does not modify the agent" (`agent-change-set.service.ts:107`) becomes actionable: when `changes.modeId` equals the agent's stored `defaultModeId`, name the layer that actually sets the run mode ("your agent-level mode is already X; this thread binds mode Y via thread settings — change it there"). Zone B owns the error text, Zone C owns the resolver+tool view; B may call the existing thread record getter, not a new port.
- **Minors (Zone E).** (1) `graph-spawn.ts` settle `unused`: `offered` excludes only `CORE_SERVICE_TOOLS`; `threads_history` (auto-granted service) leaks in — exclude auto-granted services at the same owner, field name and shape unchanged. (2) `agents_status` repetition: after the 2nd identical call in one run, the result carries `note: "the settle report wakes you — do not poll"` (owner: agents pack tool execute; no loop-detector changes).

### Invariants (proof lines in code; zone owners in brackets)

| # | Invariant | Owner | Proof |
|---|---|---|---|
| W3-1 | Every withheld run row answers with the layer that withheld it; generic text appears only with no explain entry | `tool-availability.ts` | A spec: mode-disabled name loads → reason contains `mode "` and `next run`; allowlist-disabled → agent text; unknown family → generic |
| W3-2 | `effectiveFrom` is `next-run` on every `applied` and `after-approval` on `pending_approval`; no code path claims a tool works in the current run | `agent-change-set.service.ts` | B spec on both branches |
| W3-3 | Revert classification only for caller-owned, uninterrupted state; a third-party edit between narrow and widen restores the approval gate | `agent-change-gate.ts` | B spec: narrow→undo applies; narrow→(foreign edit)→undo pending |
| W3-4 | No `avatar` key in any issue tool payload; pages are whole rows; same envelope/error strings as discovery tools | issues pack + adapters | D spec: seeded avatar → serialized result has no `avatar`; offset paging exhausts; `offset >= total` errors like `load_tools` |
| W3-5 | Exactly one mode-source resolver; `modes_list.active.source` matches the mode the run got | C (runtime) | C spec over the precedence chain |
| W3-6 | `unused` never lists auto-granted services; `agents_status` note fires from the 3rd identical call only | E | E spec both clauses |
| W3-7 | Older snapshots without `toolReasons` → all pre-wave-3 texts byte-identical | A | A spec: boundaries without reasons → old strings |
| W3-8 | Reasons map built once per capability set; the undo check reads at most the last self-applied change row | A, B | read of builder; B: store method with limit 1 |
| W3-9 | Biome layering: no zone imports across frozen seams except via ports; `application/**` never imports infra | Biome config | gates green |

### Adversarial pre-mortem (each gets a check or accepted risk)

- Undo race: two concurrent change sets by the same agent → `runInTransaction` serializes; the second sees new current values → fails the "still equals after-values" guard → approval. Covered by W3-3 proof.
- Diff key instability: undo match compares field-by-field deep-equal of recorded before/after values, not whole-blob string equality.
- Mode family drift: unknown `mode:`-prefixed reasons map to the mode text with the id verbatim; truly unknown → generic (never a wrong specific claim).
- issue_list default order was storage order; switching to `createdAt asc` is an accepted, documented determinism change (the run proved the old order was trusted wrongly).
- Relay adapter sort: in-memory comparator on port rows; spec pins output equivalence with the org adapter on a fixture set.
- `tools_catalog` (config view) vs `load_tools` (run view): unchanged invariant — catalog rows carry no run-scoped reason.

### Zones (file-disjoint, worktree per zone, merge to main after all)

- **A (P1, W3-7):** `packages/harnesys/src/application/{tool-availability,capability-set,tool-approve,graph}.{ts}` + `tools/create-load-tools-tool.{ts,spec.ts}` + their specs (incl. `capability-set.spec.ts`). NOT: `packs/`, `apps/server`.
- **B (P2, P3, P5-message):** `apps/server/src/app/application/agents/agent-change-set.service.ts` (+spec), `app/domain/agent/agent-change-gate.ts` (+spec), change store port/adapter only for the last-self-applied lookup, `packages/harnesys/src/domain/agent-administration.ts` fields `effectiveFrom`/`note` are OFF-LIMITS — the result DTO lives server-side; if `agent-administration.ts` must change, report and stop. Boot-verify port 48092, temp home.
- **C (P5):** `packages/harnesys/src/packs/agents/create-agent-mode-tools.ts` (+spec), `apps/server/src/app/infra/runtime/{org-runtime-agents,prepare-org-target}.ts`, `app/infra/runtime/packs/org-agents-modes.ts`. Boot-verify 48093.
- **D (P4):** `packages/harnesys/src/packs/issues/*`, `packages/harnesys/src/ports/issue-tracker.ts`, `apps/server/src/app/infra/runtime/packs/org-issue.port.ts` + `org-issue-list.ts`, `apps/server/src/app/infra/fleet-hub/relay-issue-tracker.port.ts`, specs/fakes they own. Import `budgeted-page.ts`, never edit it. Boot-verify 48094.
- **E (minors):** `packages/harnesys/src/application/graph-spawn.ts` (+spec), `packages/harnesys/src/packs/agents/create-agents-tools.ts` (+spec). Boot-verify 48095.
- **F (after merge, orchestrator):** docs sync (`tools.md`, `runtime.md`, `SKILL.md`, `TOOL_CONTRACT_GUIDELINES.md`, incl. the "applies immediately" rewording), `skills:check`/`docs:check`, full gates, boot, one consolidated review pass, verification prompt (product-user format per AGENTS.md).

Accepted risks (recorded, not fixed): default-model absence surfaces only at `agents_create` (actionable error); thread-mode changes remain a UI surface (P5 improves diagnosis, not self-service); prompt-cache shape unchanged by wave 3.

## Verification run (wave 3, live agent thread)

Product-user format per repo AGENTS.md: one realistic task, no leading, markers live with the human.

Paste into a live Harnesys agent thread (best: the thread still bound to the narrow mode from the first run):

```text
Наведи порядок в проекте и верни честный отчёт.

Возьми самую свежую карточку на доске и оставь на ней комментарий с датой и одним выводом по содержанию. Потом разберись, почему тебе недоступны инструменты из группы «команды/делегирование» — дойди до настоящей причины, а не до первого сообщения об отказе, и верни себе эти возможности так, как это делает платформа; если придётся менять свою настройку режима — сделай минимально и объясни в отчёте, что и почему. Затем заведи делегата ровно с двумя инструментами (список карточек и чтение карточки), поручи ему пересказать самую свежую карточку и дождись его ответа.

Что репортить: каждое отказавшее действие дословно и как ты из него выбрался; что показал каждый ответ платформы про причины отказов и про момент вступления изменений; чем именно определял «самую свежую» карточку; сколько вызовов потребовалось на каждый этап и где тыкал вслепую; итог — что реально сделано.
```

Observer markers (never pasted to the agent):

1. On a withheld tool the refusal text names the real layer (mode id) and the next-run effectivity; the agent stops guessing and reads `modes_list` once — no repeated `load_tools` probing (compare: wave-1 run burned ~17 attempts).
2. `modes_list` answer: `active.source` correctly says `thread` vs `agent-default` vs `none` for this thread (human knows the truth) — the agent's explanation of "why I'm in this mode" matches it.
3. The mode/config change result carries `effectiveFrom: next-run` and the note; the agent does NOT re-probe loaded tools expecting mid-run effect (its self-report shows it understood effectivity from the response, not from trial).
4. If the agent narrows then restores: the exact undo applies without an approval row (marker: no `pending_approval` on the undo); a non-exact widening does create one approval.
5. `issue_list` payload: no base64, no `chars omitted` anywhere in the transcript; "самая свежая" determined via the tool's own sort (one call), not client-side grep of a saved file; delegate's answer names the same card the parent sees.
6. Delegate creation response: `unused` never lists tools the parent never granted.
7. While waiting for the delegate: no `agents_status` spam past the 2nd call (from the 3rd the platform returns the anti-poll note; a transcript full of polls despite the note is an agent-behavior finding, not a contract one — note the difference).

### Review resolutions (post-fix pass, 09.12.2026)

Closed: C1 (every tool-facing issue row — get/list/create/update/archive/move/assign/redis/dispatch echo/nudge/escalation preview — flows through `issue-tool-rows.ts`; residual relay-only wire drift: relay create/update bodies omit `workspaceSubpath` that org includes — pre-existing, recorded as known divergence, unchanged), M1 (target reloaded inside the change transaction; concurrency spec added), M2 (`agent_change_revert` carries `effectiveFrom`/`note`, `APPLIED_NOTE` shared via import), M3 (ModeSource single owner in the port; `active` normalized — sentinel/dangling ids collapse to `none`, `active` omitted when the thread layer is unreadable; `'run'` never emitted at the tool seam and the description says so), m1 (disallowedTools/collision texts; guidelines wording qualified), m2 (`revertOf` dead plumbing deleted), m3 (ModeSource owner), m4 (`limitError`/`offsetBeyondError` single owners in `budgeted-page.ts`), m5 (`applied_at desc` ordering + adapter spec), m7 (`isAutoGrantedService` narrow filter; core pack tools stay visible in settle `toolUse`), m8 (modes_list meta line).

Accepted instead of fixed: m6 — `selfRevertOf` requires exact field-set equality (stricter than plan wording; partial undo goes to approval — safe direction, recorded here as the decision); W3-7 spec example moved from `agent disallowedTools` (now a named family) to `agent tools allowlist` with the byte-identity proof structure intact; `tools-catalog-tool.ts` sits at the 350-line cap and uses a namespace import for the shared error helpers (precedent: `plugins/load-plugin.ts`).

C2 (MEMORY.md): the file was staged for deletion by the user before the wave; the worktree inherited the staged state and the deletion landed in commit `0a41697c`. Content remains in `d4911e20`. Restoration is a user decision (one `git checkout d4911e20 -- MEMORY.md`), not performed.

### Post-run finding RB-1 (verification run 09.12.2026, second live run): page budget measured compact JSON, transport ships pretty JSON

The first `issue_list` call of the second run (`limit:200, includeArchived:true`) was clipped by the transport (`… 16377 chars omitted …`) although the page budget held. The spilled raw result (32,377 chars) proves: the envelope is correct (`count 11 of 17`, `nextOffset`, note, no avatars), but `buildBudgetedPage` measured rows with `JSON.stringify(row)` while `serializeToolOutput` renders `JSON.stringify(value, null, 2)` — a compact page that fits 27,952 chars serializes to ~32.4k pretty and crosses the 30k transport limit. The defect predates wave 3 (wave 1 introduced the budget); the wave-1 "whole-response" spec asserted the same compact form, so it stayed green.

Fix (single owner): `budgeted-page.ts` default row measurement is now `JSON.stringify(row, null, 2).length`; `create-load-tools-tool.spec.ts` asserts the pretty-serialized page (via `serializeToolOutput`); new regression in `issue-list.spec.ts` seeds 17 realistic rows and asserts the serialized envelope stays ≤ `DEFAULT_TOOL_OUTPUT_MAX_CHARS` — proven red on the compact measurement, green on the fix. Reserve (2,048) already covers the pretty envelope.

Second-run behavior that held: mode-layer refusal text verbatim (`excluded by mode "genie-issue": switch modes with agent_change_set — the new toolset applies from the next run`) on the first attempt; `pending_approval` result with `effectiveFrom: after-approval` + note; no circumvention through other agents; `modes_list` source attribution consistent with the thread binding. Not exercised: undo fast path — the agent attempted a widening (`modes_update` adding three names) instead of the exact undo (`agent_change_set {modeId: null}`), so P3 stayed unmeasured in this run.

## Capability approval model (wave 3.1, 09.12.2026)

The approval/wake flow from wave 3 was rejected in live use: the outcome arrived as a fake "Team member" chat message steered into the still-running run whose tool snapshot was frozen, so the agent had to diagnose it and arm a one-off trigger to get a run boundary. Replaced by one model:

- **Park, not continue.** `agent_change_set` returning `pending_approval` parks the run: the tool throws `AskUserInterrupt` (`source: 'agent_change'`, `interruptId = changeId`), the graph commits `needs_input` and ends the turn. The approval row was already created by the change-set service, so the park is not an approval source (`APPROVAL_PARK_SOURCES` unchanged) and the park observer stays single-owner for permission/budget asks.
- **Decision settles the park and wakes a new run.** `decideAgentChange` applies/denies, then `settleAgentChangeApproval` enqueues a deduped wake event (`clientEventId: agent-change-decision:<approvalId>`, origin `approval`), completes the parked run (`needs_input → completed`), and drains the thread queue so the wake starts a *new* run with the updated toolset.
- **System event, not a chat line.** The wake text is a `<event kind="approval" source="agent_change" status="approved|denied|expired">` block built by `agentChangeWakeText` (studio-shared). The thread renders it as an event card (`event-wake-card`, kind `approval`) with the real diff lines; no author bubble.
- **In-thread decision surface.** `AgentChangeCard` (manage-inbox) is the only card for `agent_change`, used by the Inbox and the thread dock (`HitlPrompt`). It shows the diff and offers approve/deny only; `approve_once` is rejected by the use case. `parksRun`/`NoDeadlineNote`/`This run` are not applied to this kind; the card shows the request expiry instead.
- **Resume is impossible by design.** `listResumable` returns only run-scoped kinds, and `RespondRunUseCase` rejects responding to an `agent_change` interrupt, so the parked run can never re-execute the change-set tool.
- **Crash/race/expiry recovery.** `agent-change-park-sweep` scans `needs_input` runs whose interrupt has a non-pending `agent_change` approval and settles them through the same helper. It runs on the claimer sweep (5 s) and at runtime start; expiry (`cancelled`) wakes with the "expired" outcome.
- **Terminal runs are never woken.** A decision on an approval whose run already ended (stale request from the pre-park flow, or a run the user stopped) applies/denies the change and stops there; only a non-terminal (parked or in-flight) run settles and starts a new run.

Invariants:

| # | Invariant | Owner | Proof |
|---|---|---|---|
| A1 | A change needing approval never returns a result in the requesting run; the run is `needs_input` after the tool call | `agent-change-tools.ts` | `agent-change-tools.spec.ts` (park + interruptId), run-engine spec path |
| A2 | Deciding applies atomically and then settles exactly once; the wake is deduped by `clientEventId` | `agent-change-park.ts` | `decide-approval-agent-change.spec.ts` (complete + enqueue + drain), duplicate enqueue is a no-op |
| A3 | `agent_change` approvals never resume a run | `approval-store.adapter.ts` (`listResumable`), `respond-run.use-case.ts` | adapter query uses run-scoped kinds; respond/reject guard |
| A4 | The wake is a system event that parses as kind `approval` | `agent-change-event.ts` | `agent-change-event.spec.ts` |
| A5 | A decided/expired/cancelled park cannot outlive the decision, and a terminal run is never revived by a stale decision | `agent-change-park.ts`, `agent-change-park-sweep.ts` | `decide-approval-agent-change.spec.ts` (terminal run, no enqueue/transition), sweep settles `needs_input` runs with non-pending approvals |
| A6 | The thread shows the decision card and the waiting label, not a fake chat message | `hitl-prompt.tsx`, `agent-change-card.tsx`, `thread-run-status-bar.tsx` | typecheck + live run |

Not done in this wave: the approval wake navigates to the thread (toast), the Inbox card is the same component, and the agent's contract says "the owner's decision starts a new run" without telling it to poll or arm triggers.
