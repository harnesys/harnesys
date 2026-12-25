# Skill and Tool Authoring

Evidence-based rules for writing tool descriptions, schemas and skills that agents can actually
select and use. Companion to [TOOL_CONTRACT_GUIDELINES.md](./TOOL_CONTRACT_GUIDELINES.md); violations
found in eval traces are product defects, not style preferences.

## Research snapshot (latest checked: 2026-12-23)

### Tool documentation is part of the interface

- **“What Do Language Models Need to Know About Their Tools?”** (Singh et al., 2026-12-05,
  <https://doi.org/10.83249/6s72-9a08>) ablates tool documentation on BFCL and τ²-bench across four
  models and three benchmarks:
  - removing **parameter descriptions** was the only removal that hurt every model; the loss came
    from argument construction where a parameter description was the only place an allowed value,
    format or entity type was stated;
  - removing the **tool-purpose / selection statement** collapsed tool selection on all three
    benchmarks;
  - moving constraints into the JSON Schema recovered baseline for two of four models, and writing
    the statement *instead of* the blank description recovered only one of four — schema and
    description are complementary, not redundant;
  - on τ²-bench removing documentation had no detectable cost because constraints lived in live
    enums and conversation. Put a constraint wherever the agent can actually see it.
- **“Schema Internalization: Moving Tool Definitions from the Prompt into the Weights”**
  (2026-12-10, <https://doi.org/10.5281/zenodo.25034700>) measures one moderately specified tool at
  1,047 of a 1,118-token prompt (~94%): schemas plus prose rules are re-sent every turn. Keep tool
  definitions lean; move long contracts and recipes into on-demand skills.
- **Anthropic Engineering, “Writing effective tools for agents — with agents”** (2025-09-11,
  <https://www.anthropic.com/engineering/writing-tools-for-agents>): build few high-impact tools,
  namespace them, return agent-friendly context (names before opaque IDs, concise/detailed modes,
  pagination/truncation with next-step hints), prompt-engineer descriptions with the “new hire”
  test (`user_id`, not `user`), and optimize against realistic multi-turn evals with held-out sets.
  Small description refinements can move accuracy dramatically; evaluate, don’t guess.

### Skills are progressively disclosed procedures

- **Agent Skills open standard** (<https://agentskills.io/specification.md>) and **Anthropic,
  “Equipping agents for the real world with Agent Skills”** (2025-10-16,
  <https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills>):
  - level 1 metadata (~100 tokens): `name` + `description` always loaded; `description` max 1024
    chars and is the trigger signal;
  - level 2: `SKILL.md` body loaded on activation, recommended <500 lines / <5,000 tokens;
  - level 3: `references/`, `scripts/`, `assets/` loaded only when the skill tells the agent to
    read/run them; reference files one level deep, with explicit “load when” guidance.
- **agentskills.io best practices** (<https://agentskills.io/skill-creation/best-practices.md>):
  start from real expertise/traces, refine with real execution, add only what the agent lacks,
  prefer gotchas over generic prose, procedures over declarations, defaults over menus, match
  specificity to fragility, explain the *why*, use templates/checklists/validation loops, and bundle
  deterministic repeated work into scripts.
- **Optimizing skill descriptions** (<https://agentskills.io/skill-creation/optimizing-descriptions.md>):
  write trigger descriptions as imperative “Use when…” including implicit user phrasings and
  near-miss boundaries; test with ~20 labeled queries (8–10 positive, 8–10 negative), 3 runs per
  query, a fixed ~60/40 train/validation split, trigger-rate threshold ~0.5, and iterate for at
  most ~5 rounds on train failures only.
- **Evaluating skill output quality** (<https://agentskills.io/skill-creation/evaluating-skills.md>):
  run each task with the skill and without it (or old vs new); grade assertions with concrete
  evidence; compare pass rate, tokens and time; read execution transcripts, not just final outputs;
  iterate until failures are empty or improvement flattens.

### Skills and tool descriptions are untrusted supply chain

- **SchemaGuard** (2026-10-15, <https://doi.org/10.32604/cmc.2026.089268>) detects adversarial
  instructions and capability mismatches in MCP manifests and skill files before admission,
  including tool poisoning and skill-file attacks.
- **“Security Weaknesses in Agent Skills: Prevalence, Safeguards and Spread Through Copies”** and
  **“Who Let the Agent Run Bash? Disclosure of Expanded Permissions in Agent Skills”** (Dec 2026,
  MSR 2027 challenge packages) study expanded permissions and copied skill files. Treat installed
  skills as executable instructions: audit scripts, network calls and declared vs actual
  permissions; never install from untrusted sources without review; keep `allowed-tools`/grants
  minimal. Harnesys `lintSkill` already flags common injection patterns.

## Rules for Harnesys tools

1. **Selection sentence first.** The opening sentence says what the tool is for and when to use it
   (and when to use a sibling instead). Destructive or confirmation-gated behavior is stated in the
   description, not only in errors.
2. **Every parameter is load-bearing.** Each parameter description states allowed values, format,
   unit, entity type, default and cross-field dependency (for example which IDs come from which
   tool). Use unambiguous names (`workflowId`, not `id`). Mirror constraints in the JSON Schema
   (`enum`, `pattern`, `minimum`, `maximum`, required fields, `additionalProperties: false`).
   Never put a constraint only in prose elsewhere.
3. **Stay within ~600 tokens per tool description** (existing rule in
   `harnesys-system/references/skills.md`). Tool description = that tool’s contract: inputs, return
   shape, errors, selection boundary. Move workflow rules, decision tables, recipes and full error
   catalogs into the owning skill and keep the description pointing to it by exact name.
4. **Errors and outputs follow TOOL_CONTRACT_GUIDELINES.** Error text carries what is wrong, the
   valid set/identity, and the next tool/page; details are supplemental. Collections default to
   compact projections, self-advertise `detail`/`summary`/`include`/pagination, and stay under the
   output budget. Prefer human-meaningful names beside ids.
5. **Evaluate tool changes.** Use realistic multi-turn tasks that require selecting among sibling
   tools and constructing constrained arguments. Measure wrong-tool calls, argument errors, retry
   loops, token use and total calls on a held-out set; inspect transcripts before and after
   editing a description or schema.

## Rules for Harnesys skills

1. **Frontmatter drives discovery.** `description` (<=1024 chars) says what the skill covers and
   its domain keywords. `when_to_use` (Harnesys extension, <=500 max / <=280 recommended) is
   imperative and concrete: user phrasings, tool names, error symptoms, “load before calling X”,
   and boundaries (“not for Y, use Z”). Avoid vague triggers (`when needed`, `general`). Test
   triggers with the 20-query train/validation recipe above.
2. **Progressive disclosure.** Keep `SKILL.md` as a router under ~500 lines / ~5,000 tokens (~20k
   chars is the current Harnesys warning line). When it grows, split by mutually exclusive
   workflows into `references/`; every reference is named in a “Load when” table with an explicit
   condition, and references stay one level deep. Keep the highest-value gotchas in `SKILL.md`
   itself.
3. **Write only what the agent lacks.** Project-specific conventions, exact defaults, commands,
   known failure modes and corrections beat textbook explanations. Prefer procedures over
   declarations, a clear default with an escape hatch over a menu, and concrete templates or
   validation loops for fragile steps. Explain *why* when judgment matters; be prescriptive when
   consistency matters.
4. **Bundle deterministic work.** If evaluation runs show the agent re-implementing the same
   parser/validator/checklist, move it into `scripts/` and state whether the agent should execute it
   or read it. Scripts need helpful errors and no hidden network/secret assumptions.
5. **Evaluate skills with and without.** Start with 2–3 realistic prompts plus a boundary case;
   grade observable assertions with evidence; compare pass rate, tokens and time against no skill or
   the previous version; read transcripts for wasted steps and ignored instructions; iterate and
   keep the version that generalizes.
6. **Treat skills as untrusted input.** Audit instructions, scripts, network use and expanded
   permissions before install; keep grants least-privilege; never copy a skill without re-review.

## Current Harnesys audit snapshot (2026-12-23, after first remediation pass)

Bundled skills measured after splitting the heavy routers (body lines/chars, reference count):

| Skill | Before (lines/chars) | Now (lines/chars) | Refs | Finding |
|---|---:|---:|---:|---|
| `issue-ops` | 957 / 95,996 | 137 / 13,323 | 5 | Split into dispatch-lifecycle, board-rules-verdicts, recipes and tools references; router keeps handoff/ready/common-mistakes |
| `agent-creator` | 290 / 36,674 | 124 / 17,113 | 3 | Router + tools/definition, delegation/permissions, graphs references |
| `org-admin` | 204 / 25,901 | 104 / 11,710 | 3 | Router + structure/access, escalation/audit, workflows references |
| `workspace-ops` | 131 / 19,723 | 83 / 8,612 | 3 | Router + agents/tools, schedules/memory, delegation references |
| `workflow-authoring` | 269 / 18,949 | 269 / 18,949 | 6 | Under 500 lines; near ~5k-token guidance, watch growth |
| `harnesys-system` | 80 / 13,702 | 80 / 13,702 | 7 | Healthy router shape |
| `automations` | 249 / 16,425 | 249 / 16,425 | 3 | Acceptable; keep an eye on growth |
| `find-skills` | missing `when_to_use` | 91 / 4,152 | 0 | Added `when_to_use` (272 chars), lint clean |
| Others | <=62 / <=4.8k | <=62 / <=4.8k | 0–9 | Within guidance |

Tool descriptions trimmed in the same pass (all now <=~2,400 chars / ~600 tokens):
`board_rule_save` 4,091 → 1,475 (details moved to trigger/action condition schema fields),
`workflow_def` actions `validate` and `create`, the workflow run snapshot tool
(now consolidated into `workflow_run_admin`) 2,411 → 1,394, `workflow_run` 2,028 → 1,698,
`agent_change_set` 2,200 → 1,851 → 4,039 total (description 1,444 + schema 2,595; field details in `agent-creator` skill, `references/delegation-and-permissions.md` §12), `shell` 6,383 (description
3,502 + schema 2,881) → 4,323 (description 2,330 + schema 1,993) with detailed shell/PTY/target
and job-control documentation moved to `harnesys-system/references/shell.md`. Constraints that lived only
in removed prose moved into parameter descriptions/schema (`workflow-authoring/references/tools.md`
updated for the workflow tools). Short ambiguous descriptions were expanded (`dashboard`,
`dashboard_widget`, `hosts_list`, `board_flow_get`, `mcp` action `remove`); `agents_manage`
(action `"update"`) was already detailed in its schema.

Remaining research-driven work:

- audit every tool's parameter descriptions and JSON Schema for prose-only constraints (enums,
  formats, units, defaults, cross-field and ID-source rules), not just the six outliers above;
- add trigger/output evals for skills and realistic multi-turn tool-selection/argument evals before
  further description tuning; keep held-out sets;
- extend `lintSkill`/CI only after the tree is clean: `description` <=1024 chars, body line/token
  budget warning, missing parameter descriptions/constraints check; keep the existing vague-trigger
  and injection-pattern warnings;
- watch `workflow-authoring`, `agent-creator`, `automations` and `harnesys-system` as they approach
  the ~5k-token body guidance.

Existing strengths: Harnesys already implements progressive disclosure (`load_skill`), compact
listings with explicit detail flags, actionable error text, tool descriptions that point to owning
skills, `lintSkill` checks (vague triggers, body size, injection patterns) and CI sync checks for
the tool catalog and bundled skills.

## PR checklist

- [ ] Tool name/namespace and opening sentence distinguish it from sibling tools.
- [ ] Every parameter has a clear name, description with constraints/units/defaults, and matching
      schema constraints; no prose-only enums/formats.
- [ ] Tool description is <=~600 tokens; detailed workflow rules live in the owning skill.
- [ ] Return shape is compact by default, self-advertises detail flags, and errors are actionable.
- [ ] Skill `description` + `when_to_use` name concrete user intents, tools, symptoms and
      boundaries; trigger eval covers near-miss negatives.
- [ ] `SKILL.md` is a router under 500 lines / ~5k tokens; references have explicit “Load when”
      conditions.
- [ ] Content adds project-specific gotchas/procedures/templates; no generic tutorial prose.
- [ ] Skill/tool evaluated with/without (or old/new) on realistic tasks, including held-out cases.
- [ ] Scripts/permissions/network audited; no secrets or unverified copied skills.
