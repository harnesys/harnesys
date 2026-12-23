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
    'Workflows: workflow_list / workflow_get / workflow_create / workflow_update / workflow_validate / workflow_publish / workflow_archive / workflow_run / workflow_status / workflow_events / workflow_control / workflow_step_retry / workflow_templates_list / workflow_template_instantiate / workflow_export / workflow_import',
  icon: 'workflow',
  meta: {
    tools: [
      {
        name: 'workflow_list',
        description:
          'List workflow definitions with query/tag/status filters, sorting, pagination and summary rows by default (detail:true for full definitions).',
      },
      {
        name: 'workflow_get',
        description:
          'Read one workflow definition with activeVersion/draft, optionally plus one immutable version.',
      },
      {
        name: 'workflow_create',
        description:
          'Create a draft workflow definition from a WorkflowSpec (schemaVersion 1), validated before writing.',
      },
      {
        name: 'workflow_update',
        description:
          'Update name, description, tags and/or the draft spec of a workflow definition.',
      },
      {
        name: 'workflow_validate',
        description:
          'Validate a WorkflowSpec (graph, references, JSON Schema, limits) without saving; returns issues with nodeId and action.',
      },
      {
        name: 'workflow_publish',
        description:
          'Publish an immutable workflow version from the draft or a replacement spec and make it active.',
      },
      {
        name: 'workflow_archive',
        description:
          'Archive (default) or restore a workflow definition; existing runs are not stopped.',
      },
      {
        name: 'workflow_run',
        description:
          'Start a workflow run asynchronously from this thread with inputs, optional pinned version, budget and idempotencyKey.',
      },
      {
        name: 'workflow_status',
        description:
          'Read one run in full: status/outcome/verdict/usage/error, steps with attempts, humanTasks, amendments and artifacts.',
      },
      {
        name: 'workflow_events',
        description: 'Read the durable workflow_events journal of a run in seq order.',
      },
      {
        name: 'workflow_control',
        description:
          'Pause, resume, stop, cancel, soft-stop or retry a workflow run (retry accepts stepPathKey/input/idempotencyKey).',
      },
      {
        name: 'workflow_step_retry',
        description:
          'Retry one workflow step by runId and stepPathKey with optional input, idempotencyKey, restart and reason.',
      },
      {
        name: 'workflow_templates_list',
        description:
          'List bundled and org workflow templates with query/tag filters, sorting, pagination and summaries by default (detail:true for full templates with spec).',
      },
      {
        name: 'workflow_template_instantiate',
        description:
          'Create a draft definition from a template with optional name/slug/description/tags and specOverride.',
      },
      {
        name: 'workflow_export',
        description:
          'Export a workflow definition with versions and dependencies as a portable WorkflowExportDocument.',
      },
      {
        name: 'workflow_import',
        description:
          'Import a WorkflowExportDocument with optional agentMapping, overwrite and name/slug overrides; syncs spec.meta.name, validates embedded specs and returns idMapping.',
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
        'Workflows are durable multi-step orchestrations (agent steps, System One decision nodes, scripts, typed HTTP/webhook and direct tool-call steps, sandboxed JS transforms, branches, parallel/foreach/loop containers, subflows, human gates, issue/notify effects). Use workflow_* tools to author and operate them: author the JSON WorkflowSpec against the input schema, run workflow_validate (zero errors and zero branch_no_default warnings), then workflow_create/update and workflow_publish. workflow_run starts asynchronously: workflow_status/workflow_events are diagnostic snapshots, not a wait API — do not poll them in a loop (repeated unchanged snapshots or journal pages return poll_loop_denied); a thread-started run posts a settle report that wakes the calling agent, so do other work or end your turn, and steer with workflow_control/workflow_step_retry; effects are never auto-retried on indeterminate failure (explicit idempotencyKey required). Load the workflow-authoring skill for the spec reference, handles, patterns, bundled templates and validation fixes. Workflow tools are removed from workflow agent steps (WORKFLOW_STEP_TOOL_POLICY), so an agent step cannot create, run or control workflows.',
    };
  },
});
