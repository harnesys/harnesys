# Core prompts

`core-conduct.md` is injected verbatim into the system prompt of every agent run by
`runLlmGenerate` (`../application/llm.ts`), ahead of the agent's own prompt. It reaches
main runs, spawned/delegated runs, and map workers alike. The request plan accounts for
it as the `system.core` section (visible in the chat composer context breakdown).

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
