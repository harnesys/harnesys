# Server adapter for the `workflows` pack

The pack itself lives in `packages/harnesys/src/packs/workflows/**` and is complete against the
contracts. Its tool handlers depend only on `WorkflowsPackPort` (exported from the pack index).

## Files in this folder

| File | Purpose |
|---|---|
| `org-workflows.pack.port.ts` | `OrgWorkflowsPackPort implements WorkflowsPackPort` over SR-DEF definition/template/transfer use-cases and SR-RUN launcher/run/control/retry use-cases + run/event repositories. |
| `org-workflows-pack.errors.ts` | Domain/use-case error → `WorkflowPackError` mapping (`version_not_published`, `workflow_invalid_state`, `workflow_step_not_retryable`, `workflow_idempotency_required`, `workflow_conflict`, `workflow_slug_taken`, `workflow_archived`, `workflow_template_not_found`, `workflow_import_invalid`, `workflow_validation_failed` (spec validation), `validation_error` (run preflight), `workflow_input_invalid`, `policy_denied`, …) with messages/actions from the skill. |
| `workflow-definition-reader.adapter.ts` | `WorkflowDefinitionReaderPort` backed by `WorkflowDefinitionRepositoryPort` (published version resolution, exact version for replay/amendments, archived definitions not startable). Replaces `UnavailableWorkflowDefinitionReader` in the SR-RUN runtime module. |
| `workflow-definition-archive.port.ts` / `.sql.adapter.ts` | Temporary narrow seam for `workflow_def action "archive"`: SR-DEF has no archive use-case or repository method yet, so this transaction flips `workflow_definitions.status` (`archived` / restore to `active` when a published version exists else `draft`). The pack adapter re-reads through `GetWorkflowUseCase` and writes the audit row (`workflow_archived` / `workflow_restored`). Move into SR-DEF when the repository/use-case gains archive. |
| `org-workflows-pack.holder.ts` | Late-bound holder (`workflowToolsDeps()`) populated by the DI provider, read by org pack wiring; mirrors `issue-tools.holder.ts`/`thread-authoring.holder.ts`. |
| `org-workflows-tools.provider.ts` | `@Injectable()` provider that injects `OrgWorkflowsPackPort` and stores it in the holder. |
| `org-workflows-tools.module.ts` | `OrgWorkflowsToolsModule`: imports definitions infra/use-case and workflow runtime modules, binds the archive SQL adapter, builds `OrgWorkflowsPackPort` from the DI use-cases, and instantiates the holder provider. Add this module to `ApiModule.imports` (or another eagerly loaded module). |
| `org-workflows.pack.port.spec.ts`, `org-workflows-tools.module.spec.ts` | Integration tests on temp SQLite + real use-cases + runtime memory harness, plus the Brix DI smoke test. |

## Adapter notes

- `startRun` calls the same `WorkflowRunLauncher` wrapped by `StartWorkflowRunUseCase` because the
  use-case only accepts a `UserPrincipal` initiator and resolves it via `WorkflowActorResolver`
  (agent tool scopes have no user id). The adapter resolves the acting agent actor from
  `scope.agentId` via `ActorDirectoryPort.findByRef(orgId, 'agent', agentId)` and passes it as
  `initiator`; origin/originRef default to thread (`tool` sets them explicitly). Published-version
  resolution, inputSchema validation, preflight limits, budget normalization, idempotency key
  dedupe, queued event and kicker all run in the launcher. If SR-RUN later accepts an agent actor in
  `StartWorkflowRunUseCase`, swap `launch.launch(...)` for `startRun.execute(...)`.
- Definitions use-cases require a `UserPrincipal` for `createdBy`/audit attribution. Agent tool
  scopes have no user; the adapter uses the agent owner user (`ActorDirectoryPort.listAgentOwners`)
  when present, otherwise falls back to `scope.agentId` (which resolves `createdBy` to `null`).
  Control/retry pass the owner principal when present for audit attribution. Consider adding
  `actorAgentId` support to the SR-DEF/SR-RUN use-cases in a follow-up.
- `listWorkflows` hides archived definitions unless `status: 'archived'` is requested (the
  repository returns them when no status filter is passed).
- `exportWorkflow(versionId)` filters the exported `versions` to that immutable version and
  recomputes its subflow `dependencies` from the full export; unknown version ids return
  `workflow_version_not_found`.
- `updateWorkflow`/`publishWorkflow`/`startRun` reject archived definitions with
  `workflow_archived` (SR-DEF use-cases do not check archive state themselves).
- `confirm`: `startRun` forwards `body.confirm` to `WorkflowRunLauncher.launch`; SR-RUN's launcher
  enforces preflight `confirmationRequired` (`WorkflowRunConfirmationRequiredException`, 409) and
  org policy (`WorkflowRunPolicyDeniedException`, 403). The pack error mapper maps them to
  `confirmation_required` (with details `confirmationRequired`, steps/agentCalls/scripts/warnings and
  an action to ask the user then retry with `confirm: true`) and `policy_denied` respectively. There
  is no org workflow confirmation-policy service in integration yet; if one is added it can plug
  into the launcher without changing the pack adapter.
- `workflow_run_admin` action `"events"`: unknown run → `workflow_run_not_found`; returns
  `{ runId, events, latestSeq, nextFromSeq }` from `WorkflowEventRepositoryPort.listAfter/latestSeq`
  (`fromSeq` default 0, `limit` default 100, clamped 1..500).

## Integration snippets (INT)

Apply these shared-wiring edits together:

1. `apps/server/src/app/domain/runtime/org-pack-list.ts`: add `'workflows'` to `ORG_PACK_NAMES`
   and `HOST_WIRED_PACKS`.

2. `apps/server/src/app/api/api.module.ts` (import + imports array next to `WorkflowRuntimeModule`):
```ts
import { OrgWorkflowsToolsModule } from '../infra/runtime/packs/workflows/org-workflows-tools.module.ts';
// @Module imports: ..., WorkflowRuntimeModule, OrgWorkflowsToolsModule, ...
```

3. `apps/server/src/app/infra/workflows/runtime/workflow-runtime.module.ts`: replace the
   unavailable definition reader with the real adapter (and make the definitions infra module
   visible; it is global, adding it to imports is safe):
```ts
import { WorkflowDefinitionsInfraModule } from '../definitions/workflow-definitions.module.ts';
import { WorkflowDefinitionReaderAdapter } from '../../runtime/packs/workflows/workflow-definition-reader.adapter.ts';
// imports: [ ..., WorkflowDefinitionsInfraModule ],
// providers:
{ provide: WorkflowDefinitionReaderPort, useClass: WorkflowDefinitionReaderAdapter },
```
Remove `UnavailableWorkflowDefinitionReader` from the providers/import list if it becomes unused
(keep the file: `UnavailableWorkflowVersionWriter` and `UnavailableWorkflowIssueOperations` are
still used there).

4. `apps/server/src/app/infra/runtime/packs/core-packs.ts`: import `workflowsCapability` from
   `harnesys` and add:
```ts
{ name: 'workflows', register: () => stubRegistration(workflowsCapability) },
```

5. `apps/server/src/app/infra/runtime/packs/org-pack-registrations.packs.ts`:
```ts
import { workflowsCapability } from 'harnesys';
import { workflowToolsDeps } from './workflows/org-workflows-pack.holder.ts';

export function workflowsRegistration(ctx: WireOrgPackContext) {
  const workflows = workflowToolsDeps();
  if (!workflows) {
    return undefined;
  }
  return registerPack(workflowsCapability, {
    ports: { workflows },
    resolveScope: ctx.liveScope,
  });
}
```
No changes are needed in `WireOrgPacksDeps`, `orgPackInputs`, `wire-org-packs.inputs.ts` or
`pack-tools-deps.ts`: the holder is global (like `issue-tools.holder.ts`), populated by
`OrgWorkflowsToolsProvider` when `OrgWorkflowsToolsModule` is initialized.

6. `apps/server/src/app/infra/runtime/packs/org-pack-registrations.ts`: import
   `workflowsRegistration` from `./org-pack-registrations.packs.ts` and add:
```ts
case 'workflows':
  return workflowsRegistration(ctx);
```

7. `apps/server/src/app/infra/runtime/packs/org-pack-requirements.ts`: import
   `workflowToolsDeps` from `./workflows/org-workflows-pack.holder.ts` and add:
```ts
case 'workflows':
  return workflowToolsDeps() !== undefined;
```

8. Update shared wiring specs that assert the exact pack list:
   - `apps/server/src/app/infra/runtime/packs/org-pack-list.spec.ts`: add `'workflows'` to the
     sorted host-wired and `wireOrgPackNames({})` expected lists (the holder is set by the module
     provider only in a booted container; in the plain unit test `wireOrgPackNames({})` includes
     `workflows` once `isHostWired` is true and the case returns true/false based on the holder —
     `workflowToolsDeps()` is undefined in an unbooted unit test, so `wireOrgPackNames({})` will
     not include it unless the test seeds the holder; verify the expected array after wiring).
   - `apps/server/src/app/infra/runtime/packs/wire-org-packs.spec.ts`: full deps registers the
     host-wired set; since `workflowsRegistration` returns `undefined` when the holder is unset,
     seed `setWorkflowToolsDeps(fakePort)` or expect the pack registration only after module init
     (adjust the assertion accordingly).

The bundled template loader already reads `apps/server/assets/workflows/*.json`
(`{ name?, description?, tags?, spec }`, lowercase slug filenames, template ids `bundled:<slug>`).
