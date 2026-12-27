---
title: "Contracts package"
order: 17
description: "What @harnesys/contracts exports, how its Zod schemas validate requests, and how server and web UI import it."
---

# Contracts package

`@harnesys/contracts` is the workspace package at `packages/contracts` that holds the shared request, response, and domain schemas for the server and web UI. It is a private package (`"private": true`) with `"module": "src/index.ts"` and a single export map entry, `"."`, mapped to `"./src/index.ts"`. There is no build output; Bun and TypeScript consume the source files directly through the workspace link.

## What is shared

The package's only runtime dependency is Zod (`zod` in its own dependencies; the root workspace pins the version through an override) and it exports a curated barrel from `src/index.ts`. It covers:

- **API bodies, queries, and DTOs**: for example `CreateAgentBodySchema`, `UpdateThreadPolicyBodySchema`, `SendThreadRunBodySchema`, `ListIssuesQuerySchema`, `CreateIssueBoardBodySchema`, `CreateEscalationPolicyBodySchema`, `CreateFeedBodySchema`, `StartWorkflowRunBodySchema`, `WorkflowRunSseFrameSchema`, and `HookTestRequestSchema`.
- **Domain vocabulary**: enums and constants such as `ThreadKindSchema`, `RunLifecycleStatusSchema`, `RunAcceptedStatusSchema`, `HOOK_EVENT_NAMES`, `IssuePrioritySchema`, `IssueTypeSchema`, `AssignmentTargetSchema`, `TriggerScriptsSchema`, `WorkflowRunStatusSchema`, and `NotificationKindSchema`.
- **Events and realtime frames**: workflow SSE frames and the `WORKFLOW_RUN_SSE_EVENT` name, workflow event types, watch frame shapes, issue events, trigger fires, and add-on event schemas.
- **Path and protocol helpers**: `WORKFLOW_ARTIFACTS_PATH_SEGMENT`, `workflowArtifactContentPath`, `WORKFLOW_RUN_CONTROL_ACTIONS`, `validateWorkflowSpec`, `globalTriggerKind`, `automationTargetKindOf`, `causes`, and similar pure helpers.
- **Feature-specific contract modules**: boards and rules, board transfer/import/export, thread contracts, feeds, workflows (spec, definitions, runs, human tasks, preflight, JSON schema, graph, templates, export), eval lab, dashboards (doc model, primitives, templates, catalog), add-ons platform views, add-on capability documents, hosts, sources, memory, skills, plugins, MCP, LSP, providers, usage, and identity links.

Some source files are exported through domain barrels rather than directly from `index.ts`: `domains-work.ts` re-exports threads, issues, boards, source, and workflow contracts; `domains-org.ts` re-exports org, automations, execution profile, fleet, fleet secrets, git machine, LSP, MCP, org execution snapshot/settings, toolchain, UI visibility, vault, and worker org-operation contracts; `domains-agents.ts` re-exports agent, hooks, model, approvals, capabilities, content, file access, memory, mode presets, and skills. Import from the package root (`@harnesys/contracts`); deep imports are not part of the package export map.

## Schemas and types

Every contract schema follows the same pattern: a `const XxxSchema = z.object(...)` (or enum/union) followed by `export type Xxx = z.infer<typeof XxxSchema>`. Constant tuples and literal values are exported alongside them for UI use. The schema is the source of truth; the type is derived, so runtime parsing and compile-time typing cannot drift.

Representative contracts:

```ts
export const CreateIssueBoardBodySchema = z
  .object({
    name: z.string().trim().min(1),
    description: z.string().trim().optional(),
    color: z.string().trim().optional(),
    icon: z.string().trim().optional(),
    template: BoardTemplateKeySchema.optional(),
    statuses: z.array(BoardStatusSchema).min(2).optional(),
    departmentId: z.string().uuid().nullable().optional(),
    maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema.optional(),
    maxConcurrentRuns: IssueBoardMaxConcurrentRunsSchema.nullable().optional(),
  })
  .refine((body) => (body.template === undefined) !== (body.statuses === undefined), {
    message: 'provide either template or statuses',
    path: ['template'],
  });
```

Other schemas use `superRefine` or `.refine` for cross-field rules: `CreateThreadBodySchema` limits public kinds to `direct`, `chat`, `group`, and `issue` (not `workflow` or `subagent`); `SendThreadRunBodySchema` requires skills to accompany text or attachments, requires `sourceId` and `worktreeId` together, and makes `workspaceRef` mutually exclusive with them; `AgentConfigSchema` rejects forbidden eval-lab keys, validates avatar mode/emoji, observability settings, compaction port refs, and positive `maxConcurrentRuns`; escalation policies require unique statuses and 1–10 steps; workflow start/validate schemas describe `confirm` and spec placement in `.describe()` metadata that also feeds the OpenAPI document.

Schema tests live beside the contracts (for example `thread.spec.ts`, `compaction.spec.ts`, `workflows-spec.spec.ts`, `workflows-json-schema.spec.ts`, `agent-model.spec.ts`, `board-templates.spec.ts`) and run with `bun test` in the normal workspace test run.

## Validation

On the server, Brix parameter decorators take the schema directly: `@Body(Schema)` parses the JSON body, `@Query(Schema)` parses the collapsed query object, and `@Param` values are read as strings and converted or validated in the controller/use case. The adapter uses `safeParse` in `packages/brix/src/validation/zod-pipe.ts`; a failed parse throws `BadRequestException` with message `Validation failed for body` or `Validation failed for query` and `details: { issues }` from Zod. Zod `.default()`, `.prefault()`, and transforms are applied before the handler receives the value. Repeated query keys arrive as an array of strings; single keys arrive as a string.

Routes without a `@Body(Schema)` decorator that need multipart or raw bodies parse them manually with `ctx.req.parseBody()` or `arrayBuffer()` and then validate in the use case or with a local Zod schema (thread attachments require a `file` field; preset import accepts multipart `file` or a raw archive; app webhooks read raw bytes up to 1 MiB; add-on routes validate a route's `requestSchema` through the SDK schema helper). Domain-level validation is not limited to the contracts package: use cases enforce capability checks, resource state, and invariants and throw domain exceptions that map to the API error envelope. Controllers generally type their return values with the contract response types, but the server does not run a response schema parse before sending JSON, so response shapes are maintained by construction and tests rather than by output validation.

The same schemas can be used by clients for form validation and optimistic checks, but the server remains authoritative: web UI forms often construct a typed body from contract types and rely on the API's `VALIDATION_ERROR` issues for field-level messages.

## Importing

Server controllers import schemas and types from the package root:

```ts
import type { CreateAgentBody, AgentPublic } from '@harnesys/contracts';
import { CreateAgentBodySchema } from '@harnesys/contracts';

@Post()
async create(@Body(CreateAgentBodySchema) body: CreateAgentBody): Promise<AgentPublic> {
  // ...
}
```

The web UI does the same in its API modules under `apps/webui/src/shared/api`, mixing type-only imports with runtime constants and schemas where it needs defaults or parsing:

```ts
import type { ListAutomationsResponse } from '@harnesys/contracts';

const res = await apiJson<ListAutomationsResponse>(`${automationsBase(orgId)}`);
const items = res.items;
```

`tsconfig.json` in the package uses `moduleResolution: "bundler"`, `allowImportingTsExtensions: true`, `verbatimModuleSyntax: true`, and `noEmit: true`; the root workspace typecheck includes `bun run --cwd packages/contracts typecheck`. The CLI (`@harnesys/cli`) intentionally has no `@harnesys/contracts` dependency and does not import it; it stays standalone and uses its own plain HTTP client types. The server uses contracts both in controllers and in domain/infra ports (for shared enums and DTO shapes), while `@harnesys/studio-shared` holds UI-oriented mirror types such as watch frames and domain events that are not part of this package.
