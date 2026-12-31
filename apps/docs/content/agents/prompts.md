---
title: "Prompts and instructions"
order: 14
description: "How an agent's system prompt is assembled, how reusable organization prompts work, and what prompt variables and caching are supported."
---

## System prompt

An agent's `instructions` field is the author-editable part of the system prompt. It is stored as prompt key `main` and read for nodes whose `prompt` is `"main"` (the default ReAct `think` node uses `main`). The complete system prompt is assembled at each model call in this order:

1. **Core conduct** — platform rules compiled into the engine (`core-conduct.md`): legal means only, stop/report/escalate on denials, workarounds require permission, platform gaps, task fidelity and full disclosure, and master rules. It outranks conflicting instructions from any other source; only the user may grant an exception.
2. **Agent instructions** — the substituted `instructions` text for the node's prompt key.
3. **Pack instructions** — instructions contributed by enabled capability packs (for example memory packs explaining how to store facts, knowledge packs explaining corpus search, the semantic memory projection guidance).
4. **Context note** — rendered by the server for the run: thread context files (`AGENTS.md` by default, up to 32 KiB per file and 64 KiB total, in priority order where earlier files win conflicts; missing, empty, binary, blocked, outside-root, or over-budget files are skipped and recorded).
5. **Channel note** — for group threads, guidance about members, mentions, and history coverage.
6. **Skills section** — when skills are enabled: "Skills may exist for your task; if unsure, call skills_list before starting."
7. **Structured output section** — when the model node declares an output schema: the schema plus an instruction to return only matching JSON.
8. **Tool guidance** — guidance text attached to visible tools by the tool registry (for example the delegation guidance for `agents_spawn` and `agents_run`).
9. **Runtime section** — machine name, environment, thread id and kind, workspace mode and path, shared sources, thread files directory, and path rules.
10. **Tools section** — "Capabilities available in this model call:" with tool names grouped by group, followed by each tool's wire schema and the instruction to use only listed capabilities or those exposed by the deferred catalog.

The assembled prompt is hashed into a prompt cache key together with the agent, provider, model, sorted tool set, and output schema.

Beyond the system prompt, the model receives:

- **Mode block.** Active mode instructions and force-loaded mode skills are rendered as a tagged `<mode id="..." name="...">` user context block. An inactive mode emits a cleared `<mode inactive="true">` marker. Because the block is outside the system prompt, mode switches do not change the cached prefix.
- **Recommended skills block.** Enabled `agent.skills` are rendered as `<recommended-skills>` with name, description, when-to-use, and file list; these are reminders only and do not restrict what `skills_list`/`load_skill` can load.
- **Runtime notes.** Provider notes are assembled into a "Runtime notes (refreshed before this step)" tail after history projections: capabilities digest, semantic memory index and pins, team card, budget warnings and policy, hook context/reminders, thread feedback, and loop/failure warnings. Notes are not part of the cached system prompt.
- **Compaction and attachments.** Compacted history markers, materialized attachments/tool media, and deferred tool catalogs are folded into request messages as described in [Thread compaction](/threads/compaction/) and [Threads](/threads/).

There is one prompt per agent record (`main`); graph nodes can reference named prompts from `agent.prompts` but the UI agent editor edits only `main`. See [Agent graph](/agents/graph/) for per-node prompts.

## Org prompts

Organization prompts are reusable prompt templates that people insert into a chat composer; they are **not** injected into the system prompt automatically. They are stored per organization and can also be supplied by plugins.

Prompt records have:

- `name` — trimmed, 1–80 characters, cannot contain `/`, `\`, `:`, or newlines (`prompt name cannot contain slashes, colons or newlines`);
- `description` — the markdown prompt body, trimmed, 1–20000 characters. A derived single-line `summary` (max 140 chars, markdown stripped and long text truncated with `…`) is shown in lists;
- `scope` — `{ kind: "org" }` for the whole organization, or `{ kind: "agents", agentIds }` with 1–100 existing agents (`prompt scope requires at least one agent`, `prompt scope references unknown agent: ...`);
- `skills` — up to 10 optional skill names attached to the prompt; selecting the prompt inserts those skill chips into the composer alongside its text, and prompt lists show them as skill badges;
- `origin` — `custom` (editable/deletable) or `plugin` with `pluginName` (read-only). Plugin prompts are native `command` components from plugins enabled for the agent, named `<plugin>:<command>`, with an optional frontmatter description/summary and plugin variables expanded (`${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`, `${CLAUDE_SKILL_DIR}`, user config). Plugin prompts are listed only when the plugin is enabled for that agent.

Listing prompts with an `agentId` returns org-scoped custom prompts, prompts scoped to that agent, and plugin prompts from enabled plugins, sorted by name. Without an agent only custom prompts are returned. When the thread prompt list is used, choosing a prompt inserts its description body into the composer as plain text and inserts its attached skill chips; it then goes to the agent as the user message. Choosing a prompt from the composer picker does the same. Saving a user message as a prompt carries over the skills requested on that message. Prompts are not auto-executed, parameterized, or appended to instructions.

## Prompt variables

Two different substitution mechanisms exist:

- **Agent/graph prompt templates** use `{$expr}` placeholders. At model-call time `substitutePrompt` replaces every `{$...}` with the JSON-stringified result of evaluating the expression against slots `input`, `state`, `output`, and `resume`. If the expression fails to evaluate, the placeholder is left unchanged. Example: `{$input.query}` or `{$state.messages}`. This applies to the agent's `instructions` and graph node prompts. Graph node `messages`, conditions, and node arguments use the graph expression language described in [Agent graph](/agents/graph/).
- **Hook handlers** replace `$ARGUMENTS` with the event payload JSON in `prompt` and `agent` handlers; if `$ARGUMENTS` is absent, the payload JSON is appended to the prompt. MCP tool hook inputs use `${dotted.path}` placeholders. Plugin command prompts expand plugin root/data/skill-dir variables and user config at load time.

Organization prompts are plain markdown inserted verbatim; they do not evaluate variables.

## Prompt caching

Prompt caching keeps provider-side prefixes reusable:

- The engine computes a deterministic `promptCacheKey` from `agentId`, provider driver, model name, the full assembled system prompt, a digest of sorted tool names with descriptions and input schemas, and the optional output schema. Runtime notes, history, and runtime values are excluded so repeated steps and parallel workflow items share the same key. The key and tool-set digest appear in model stats and request plans.
- Changing instructions, tools/schemas, model/provider, agent id, or structured output schema changes the key and invalidates the cached prefix. Stable tool sets and stable system prompts are therefore rewarded.
- Mode instructions and mode skills are delivered as user context blocks rather than appended to the system prompt, preserving the cached system prefix across mode switches.
- For Anthropic and MiniMax drivers, the last two messages receive ephemeral cache-control breakpoints (messages can carry provider options); cache hit tokens are recorded in usage when the provider reports them.
- Microcompaction is byte-stable between passes so cached history prefixes keep hitting; the pre-compaction note and compaction summary themselves replace history and start a new prefix.

See [Models and context](/agents/context/) for model and generation settings and [Models usage](/models/usage/) for how cached tokens appear in usage accounting.

## Editing prompts

- **Agent instructions.** Edit **Instructions** in the agent dialog's Identity pane, or call `agents_manage` action `update` with `instructions` (host runtime only). Saving updates the agent record; new runs use the new text. There is no separate version history in the agent dialog; the agent root node prompts are part of the agent config and travel in presets.
- **Mode instructions.** Edit `instructions` on an agent-local mode in the Modes pane, or on an organization mode preset in Settings → Mode presets (0–6000 characters). These are rendered in the `<mode>` block, not in the system prompt.
- **Organization prompts.** The prompt list appears in the thread's start section ("Start with") and the composer prompt picker. **Add prompt** / **New prompt** opens the editor with **Name**, **Description** (markdown editor; "Markdown prompt body. It is inserted into the composer and goes to the agent as the prompt."), **Skills** chip input (up to 10), and **Scope** segmented control **Entire organization** / **Selected agents** with an agent checklist. Validation is shown on submit: name required, max 80, no slashes/colons/newlines; description required, max 20000; at least one agent and at most 100 when scope is selected agents. Custom prompts can be edited and deleted from the list; deletion asks "Delete "<name>"? This prompt will be removed and no longer available to agents." Plugin prompts show a plugin badge and no edit controls.
- **Plugin prompt files.** Plugin command markdown is authored and installed as part of the plugin; see [Plugins](/integrations/plugins/). Its prompt text is read-only in Studio and reflects the installed plugin version.

Prompt changes affect subsequent runs or subsequent messages as appropriate; an active run keeps the system prompt it started with.
