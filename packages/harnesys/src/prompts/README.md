# Core prompts

`core-conduct.md` is injected verbatim into the system prompt of every agent run by
`runLlmGenerate` (`../application/llm.ts`), ahead of the agent's own prompt. It reaches
main runs, spawned/delegated runs, and map workers alike. The request plan accounts for
it as the `system.core` section (visible in the chat composer context breakdown).

## Capability-scoped guidance

Guidance about a specific capability lives in its own markdown file here (for example
`delegation.md`) and is registered in `guidance.ts` under an id from
`../domain/prompt-guidance.ts`. Tools opt into it with `guidance: ['id']` in their
`ToolDefinition`; `resolvePromptGuidance` (`../application/prompt-guidance.ts`) collects
only the ids of tools actually visible in the model call (after allowlists, denial,
and progressive/deferred exposure). An agent that cannot call the tool never sees its
section. Each section is accounted for in the request plan as `system.guidance.<id>`.

To add guidance for another tool combination: add the markdown file, register its id and
text in `guidance.ts`, and reference the id from the relevant tool definitions. Do not
add capability checks to `llm.ts` or global text to `core-conduct.md`.

## Editing

- Edit rules directly in `core-conduct.md`. The `## Master rules` section at the bottom
  is the place for additional owner instructions; they carry the same force as the core.
- The text is loaded at module load (`import ... with { type: 'text' }`). Changes apply
  after a server restart; the dev stand watcher restarts on changed imports.
- Keep it lean: the full text is sent on every model call of every agent.

## Scope

Tool-less internal model utilities (route classifier, compaction summarizer, hook
`promptModel`) do not receive it: they cannot act on the world, so conduct rules there
would only spend tokens and risk distorting structured output.
