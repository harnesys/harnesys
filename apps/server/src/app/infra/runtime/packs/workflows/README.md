# Server adapter for the `workflows` pack (next pass, after G4)

The pack itself lives in `packages/harnesys/src/packs/workflows/**` and is complete against the
contracts. Its tool handlers depend only on `WorkflowsPackPort` (exported from the pack index):

```ts
import { registerPack, workflowsCapability, type WorkflowsPackPort } from 'harnesys';

registerPack(workflowsCapability, {
  ports: { workflows: new OrgWorkflowsPackPort(deps) },
  resolveScope: ctx.liveScope,
});
```

The server adapter (`apps/server/src/app/infra/runtime/packs/workflows/org-workflows.pack.port.ts`)
and its registration/wiring are deferred until SR-DEF and SR-RUN are merged (G4), because their
use-cases do not exist in the integration base yet. Do not add fake production implementations.

## What the adapter must implement (`WorkflowsPackPort`)

All methods take `scope: CapabilityScope` (orgId, acting agentId, origin threadId) and must enforce
org scoping, workflow permissions/confirmation policy and audit through the server use-cases.
Throw `WorkflowPackError` (from the pack) with a stable `code`, human `message` and optional
`action`/`details` so the tool guard surfaces actionable failures.

| Port method | SR-DEF / SR-RUN use-case needed | Notes |
|---|---|---|
| `listWorkflows(scope, query)` | SR-DEF list definitions use-case | filter query/tag/status; default live (non-archived) |
| `getWorkflow(scope, workflowId)` | SR-DEF get definition use-case | include activeVersion/draft metadata |
| `getWorkflowVersion(scope, workflowId, versionId)` | SR-DEF get version use-case | immutable version |
| `createWorkflow(scope, body)` | SR-DEF create definition use-case | validates spec via CORE, starts draft, slug uniqueness error `workflow_slug_taken` |
| `updateWorkflow(scope, workflowId, body)` | SR-DEF update definition use-case | draft spec/metadata; archived definition error `workflow_archived` |
| `publishWorkflow(scope, workflowId, body)` | SR-DEF publish version use-case | immutable version + active; surface `workflow_validation_failed` issues, `workflow_version_conflict` |
| `setWorkflowArchived(scope, workflowId, archived)` | SR-DEF archive/restore use-case | returns `{ definition }` |
| `startRun(scope, body)` | SR-RUN start run use-case | `body.origin='thread'`, `body.originRef.threadId=scope.threadId`; initiator from `scope.agentId`; enforce `version_not_published`, input schema, limits/budget, confirmation (`policy_denied` / `confirmation_required`), idempotency key |
| `getRun(scope, runId)` | SR-RUN get run use-case | full `{ run, steps, humanTasks, amendments, artifacts }`; `steps[].pathKey` drives step retry |
| `listRunEvents(scope, runId, query)` | SR-RUN list events use-case | `workflow_events` ascending seq after `fromSeq`, `limit` 1..500 (default 100), `latestSeq`, `nextFromSeq` |
| `controlRun(scope, runId, body)` | SR-RUN control use-case | pause/resume/stop/cancel/soft-stop; `workflow_invalid_state` on bad transition, `workflow_conflict` on races |
| `retryRun(scope, runId, body)` | SR-RUN retry run use-case | optional stepPathKey/input/idempotencyKey; require idempotencyKey for effects (`workflow_idempotency_required`) |
| `retryStep(scope, runId, stepPathKey, body)` | SR-RUN step retry use-case | returns `{ step, run }`; `workflow_step_not_found` / `workflow_step_not_retryable` |
| `listTemplates(scope, query)` | SR-DEF templates list use-case | bundled loader from `bundledAssetsRoot()/workflows` + org templates |
| `instantiateTemplate(scope, templateId, body)` | SR-DEF instantiate template use-case | creates draft definition; `workflow_template_not_found`, `workflow_validation_failed`, `workflow_slug_taken` |
| `exportWorkflow(scope, workflowId, versionId?)` | SR-DEF export use-case | returns `WorkflowExportDocument` (no secrets) |
| `importWorkflow(scope, body)` | SR-DEF import use-case | validates specs, `agentMapping`, `overwrite`; `workflow_import_invalid` / `workflow_conflict` |

## Registration seams (INT)

- `apps/server/src/app/domain/runtime/org-pack-list.ts`: add `'workflows'` to `ORG_PACK_NAMES` and
  `HOST_WIRED_PACKS`.
- `apps/server/src/app/infra/runtime/packs/org-pack-registrations.packs.ts`: add
  `workflowsRegistration(ctx)` registering `workflowsCapability` with `ports: { workflows }` when
  the workflow runtime/definition deps are wired.
- `org-pack-requirements.ts`: `case 'workflows': return deps.workflows !== undefined;`
- `wire-org-packs.ts` / `org-runtime.types.ts` / `wire-org-packs.inputs.ts` / `pack-tools-deps.ts`
  (or a holder like `issue-tools.holder.ts` if workflows deps are late-bound): provide the adapter.
- `org-pack-registrations.ts`: `case 'workflows': return workflowsRegistration(ctx);`.
- `core-packs.ts`: add `{ name: 'workflows', register: () => stubRegistration(workflowsCapability) }`.
- `org-agent-tools-packs.ts`: no change (resolution is driven by the pack inventory).
- `packages/harnesys/index.ts` / `packages/harnesys/src/packs/index.ts`: export
  `workflowsCapability`, `WorkflowsCapabilityPorts`, `WorkflowsPackPort`, `WorkflowPackError`,
  `workflowPackError`, `runWorkflowGuard`, `validateWorkflowSpecWithActions` and port result types.

## Bundled templates

SR-DEF's bundled template loader reads `apps/server/assets/workflows/*.json`
(`{ name?, description?, tags?, spec }`, lowercase slug filenames). All 9 templates are validated by
`packages/harnesys/src/packs/workflows/bundled-templates.spec.ts`.
