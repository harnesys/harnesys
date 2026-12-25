import { definePack } from '../../domain/pack.ts';
import { createWorkflowDefinitionTools } from './definition-tools.ts';
import type { WorkflowsPackPort } from './port.ts';
import { createWorkflowRunTools } from './run-tools.ts';
import { createWorkflowTemplateTools } from './template-tools.ts';

export {
  runWorkflowGuard,
  WorkflowPackError,
  type WorkflowPackErrorInit,
  type WorkflowToolErrorResult,
  workflowPackError,
} from './errors.ts';
export type {
  WorkflowRunEventsQuery,
  WorkflowRunEventsResult,
  WorkflowsPackPort,
} from './port.ts';
export { validateWorkflowSpecWithActions } from './validation.ts';

export interface WorkflowsCapabilityPorts {
  workflows: WorkflowsPackPort;
}

export const workflowsCapability = definePack<WorkflowsCapabilityPorts, Record<string, unknown>>({
  name: 'workflows',
  version: '1.0.0',
  description:
    'Workflows: workflow_def (actions list/get/create/update/validate/publish/archive/export/import) / workflow_run / workflow_run_admin / workflow_template',
  icon: 'workflow',
  meta: {
    tools: [
      {
        name: 'workflow_def',
        description:
          'Manage workflow definitions by action: list (filters, sort, pagination, summaries by default, detail:true full definitions), get (definition with activeVersion/draft, optional versionId/summary/nodeIds projection), create (draft from a validated WorkflowSpec), update (metadata/draft spec or specPatch), validate (WorkflowSpec graph/references/JSON Schema/limits without saving; issues carry nodeId and action), publish (immutable active version from draft or replacement spec), archive (archive by default or restore; existing runs are not stopped), export (portable WorkflowExportDocument), or import (WorkflowExportDocument with optional agentMapping/overwrite/name/slug; syncs spec.meta.name, validates embedded specs and returns idMapping).',
      },
      {
        name: 'workflow_run',
        description:
          'Start a workflow run asynchronously from this thread with inputs, optional pinned version, budget and idempotencyKey.',
      },
      {
        name: 'workflow_run_admin',
        description:
          'Operate on one workflow run by action: status (diagnostic snapshot: status/outcome/verdict/usage/error, steps with attempts, humanTasks, amendments and artifacts), events (durable journal in seq order), pause/resume/stop/cancel/soft-stop/retry (steer the run: reason optional; retry accepts stepPathKey/input/idempotencyKey), or step_retry (retry one step by runId and stepPathKey with optional input, idempotencyKey, restart and reason).',
      },
      {
        name: 'workflow_template',
        description:
          'Manage workflow templates by action: "list" lists bundled and org templates with query/tag filters, sorting, pagination and summaries by default (detail:true for full templates with spec); "instantiate" creates a draft definition from a template with optional name/slug/description/tags and specOverride.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => {
    const deps = {
      port: ctx.ports.workflows,
      resolveScope: () => ctx.scope,
    };
    return {
      tools: [
        ...createWorkflowDefinitionTools(deps),
        ...createWorkflowRunTools(deps),
        ...createWorkflowTemplateTools(deps),
      ],
      instructions:
        'Workflows are durable multi-step orchestrations (agent steps, System One decision nodes, scripts, typed HTTP/webhook and direct tool-call steps, sandboxed JS transforms, branches, parallel/foreach/loop containers, subflows, human gates, issue/notify effects). Use workflow_* tools to author and operate them: author the JSON WorkflowSpec against the input schema, run workflow_def action "validate" (zero errors and zero branch_no_default warnings), then workflow_def action "create"/"update" and action "publish". workflow_run starts asynchronously: workflow_run_admin action "status"/"events" are diagnostic snapshots, not a wait API — do not poll them in a loop (repeated unchanged snapshots or journal pages return poll_loop_denied); a thread-started run posts a settle report that wakes the calling agent, so do other work or end your turn, and steer with workflow_run_admin actions pause/resume/stop/cancel/soft-stop/retry or action "step_retry"; effects are never auto-retried on indeterminate failure (explicit idempotencyKey required). Load the workflow-authoring skill for the spec reference, handles, patterns, bundled templates and validation fixes. Workflow tools are removed from workflow agent steps (WORKFLOW_STEP_TOOL_POLICY), so an agent step cannot create, run or control workflows.',
    };
  },
});
