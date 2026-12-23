import {
  CreateWorkflowBodySchema,
  type GetWorkflowResponse,
  type ListWorkflowsQuery,
  PublishWorkflowBodySchema,
  UpdateWorkflowBodySchema,
  type WorkflowDefinition,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runWorkflowGuard } from './errors.ts';
import type { WorkflowsPackPort } from './port.ts';
import {
  ARCHIVE_WORKFLOW_INPUT,
  CREATE_WORKFLOW_INPUT,
  GET_WORKFLOW_INPUT,
  LIST_WORKFLOWS_INPUT,
  ListWorkflowsToolInputSchema,
  PUBLISH_WORKFLOW_INPUT,
  UPDATE_WORKFLOW_INPUT,
  VALIDATE_WORKFLOW_INPUT,
  WORKFLOW_LIST_SORTS,
} from './schemas.ts';
import { invalidWorkflowInput, validationFailedResult } from './tool-input.ts';
import { validateWorkflowSpecWithActions } from './validation.ts';

export interface WorkflowToolsDeps {
  port: WorkflowsPackPort;
  resolveScope: () => CapabilityScope;
}

type WorkflowListSort = (typeof WORKFLOW_LIST_SORTS)[number];

function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareIds(a: { id: string }, b: { id: string }): number {
  return compareStrings(a.id, b.id);
}

function compareTimestamps(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
    return ta < tb ? -1 : 1;
  }
  return compareStrings(a, b);
}

function sortWorkflowDefinitions(
  items: readonly WorkflowDefinition[],
  sort: WorkflowListSort,
): WorkflowDefinition[] {
  return [...items].sort((a, b) => {
    let primary = 0;
    switch (sort) {
      case 'updated_desc':
        primary = compareTimestamps(b.updatedAt, a.updatedAt);
        break;
      case 'updated_asc':
        primary = compareTimestamps(a.updatedAt, b.updatedAt);
        break;
      case 'created_desc':
        primary = compareTimestamps(b.createdAt, a.createdAt);
        break;
      case 'created_asc':
        primary = compareTimestamps(a.createdAt, b.createdAt);
        break;
      case 'name_asc':
        primary =
          compareStrings(a.name.toLowerCase(), b.name.toLowerCase()) ||
          compareStrings(a.name, b.name);
        break;
      case 'name_desc':
        primary =
          compareStrings(b.name.toLowerCase(), a.name.toLowerCase()) ||
          compareStrings(b.name, a.name);
        break;
    }
    return primary !== 0 ? primary : compareIds(a, b);
  });
}

function toWorkflowQuery(input: z.infer<typeof ListWorkflowsToolInputSchema>): ListWorkflowsQuery {
  const query: ListWorkflowsQuery = {};
  if (input.query !== undefined) {
    query.query = input.query;
  }
  if (input.tag !== undefined) {
    query.tag = input.tag;
  }
  if (input.status !== undefined) {
    query.status = input.status;
  }
  return query;
}

async function executeWorkflowList(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const parsed = ListWorkflowsToolInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_list', parsed.error.issues);
  }
  const input = parsed.data;
  const response = await deps.port.listWorkflows(scope, toWorkflowQuery(input));
  const sorted = sortWorkflowDefinitions(response.items, input.sort);
  const total = sorted.length;
  const page = sorted.slice(input.offset, input.offset + input.limit);
  const items = input.detail ? page : page.map(workflowSummary);
  const hasMore = input.offset + input.limit < total;
  return {
    items,
    count: items.length,
    total,
    offset: input.offset,
    limit: input.limit,
    ...(hasMore ? { nextOffset: input.offset + input.limit } : {}),
  };
}

function workflowSummary(item: WorkflowDefinition) {
  return {
    id: item.id,
    slug: item.slug,
    name: item.name,
    description: item.description,
    tags: item.tags,
    status: item.status,
    activeVersionId: item.activeVersionId,
    draftVersionId: item.draftVersionId,
    latestVersionNumber: item.latestVersionNumber,
    versionCount: item.versionCount,
    runCount: item.runCount,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

interface WorkflowIdInput {
  workflowId: string;
  versionId?: string;
}

interface UpdateInput {
  workflowId: string;
  name?: string;
  description?: string;
  tags?: string[];
  spec?: unknown;
}

interface PublishInput {
  workflowId: string;
  spec?: unknown;
  changeNote?: string;
}

export function createWorkflowDefinitionTools(deps: WorkflowToolsDeps): ToolDefinition[] {
  return [
    tool('workflow_list', {
      group: 'workflows',
      description:
        'List workflow definitions in this organization with filters (query: name/description/slug/tags substring, tag, status draft|active|archived; live definitions are listed by default and archived ones only with status="archived"), sort (updated_desc default, updated_asc, created_desc, created_asc, name_asc, name_desc; ties broken by id), pagination (limit 1..200 default 50, offset default 0) and detail (default false). Returns { items, count, total, offset, limit, nextOffset? } where total is the number of filtered definitions before pagination and nextOffset is present only when more rows remain. By default items are compact summary rows { id, slug, name, description, tags, status, activeVersionId, draftVersionId, latestVersionNumber, versionCount, runCount, createdAt, updatedAt } without activeVersion/draft specs. Pass detail:true for full WorkflowDefinition rows including specs, or use workflow_get for one definition with activeVersion/draft. Use workflow_templates_list for starter templates and workflow_run to start a published version. Errors: workflow_input_invalid (bad filter/sort/pagination values).',
      input: LIST_WORKFLOWS_INPUT,
      sideEffect: 'read',
      execute: (raw) => runWorkflowGuard(async () => await executeWorkflowList(deps, raw)),
    }),
    tool('workflow_get', {
      group: 'workflows',
      description:
        'Read one workflow definition by id, including activeVersion and draft (full WorkflowSpec, inputSchema, outputSchema, capabilities, contentHash, version metadata). Pass versionId to also return that immutable version. Returns { definition, version? }. Use it before workflow_update/workflow_publish/workflow_run, and to inspect inputSchema before passing inputs. Errors: workflow_not_found (call workflow_list for exact ids), workflow_version_not_found, workflow_input_invalid.',
      input: GET_WORKFLOW_INPUT,
      sideEffect: 'read',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as WorkflowIdInput;
          const response = await deps.port.getWorkflow(scope, input.workflowId);
          if (input.versionId === undefined) {
            return response;
          }
          const version = await deps.port.getWorkflowVersion(
            scope,
            input.workflowId,
            input.versionId,
          );
          return {
            definition: response.definition,
            version: version.version,
          } satisfies GetWorkflowResponse & { version: typeof version.version };
        }),
    }),
    tool('workflow_create', {
      group: 'workflows',
      description:
        'Create a workflow definition from a WorkflowSpec (schemaVersion 1). Input is CreateWorkflowBody: name (required), optional slug (lowercase a-z/0-9/-; derived from name when omitted), description, tags, and spec (required). The input schema is the contract WorkflowSpec: meta { name, description?, tags?, icon?, color? }, inputs/outputs JSON Schema (draft 2020-12), phases [{ id, title }], graph { nodes, edges, layout? }, optional budget. Node types: start, end, agent, decision, script, transform, branch, parallel, foreach, loop, subflow, human, wait, issueOp, notify, note, fail. A decision node (state, optional images/model, 1..16 questions of type boolean/choice/score/box) returns calibrated answers/confidence/legend; it is a leaf step (handles out/error), not an agent, needs no agentId/tools, and its output is read as steps.<id>.output.answers.<qid>.choice|probability|score|box and steps.<id>.output.confidence.<qid>. Graph rules: exactly one start node, at least one end node, unique node/edge ids, valid handles (out/error; branch case:<id>/default; foreach done/empty/error; loop done/exhausted/error; parallel done/error), no cycles outside loop bodies, every path ends. Step references use steps.<nodeId>.output and must point to a preceding dominating step; templates use only data references {{ inputs.x }}, {{ steps.<nodeId>.output.y }}, {{ item }}, {{ index }}, {{ items }}, {{ iteration }}; expressions belong in when/until/while/items/concurrency/itemKey. Loop output is { iterations: [body end outputs], exhausted: boolean } (read exhausted and iterations; index into iterations in a transform, not with dynamic steps.<id>[...] expressions). End node output accepts template strings or literal JSON values; whole-template bindings keep raw JSON types. The spec is validated before writing: errors return { error: "workflow_validation_failed: ...", code, action, issues[] } with path/nodeId and an action for each issue. Always run workflow_validate first, fix every error and every branch_no_default warning. A new definition has no published version until workflow_publish. Example: { "name": "Audit files", "slug": "audit-files", "tags": ["audit"], "spec": { "schemaVersion": 1, "meta": { "name": "Audit files" }, "inputs": { "type": "object", "properties": { "target": { "type": "string" } }, "required": ["target"] }, "outputs": {}, "phases": [], "graph": { "nodes": [{ "id": "start", "type": "start" }, { "id": "done", "type": "end" }], "edges": [{ "id": "e1", "from": "start", "fromHandle": "out", "to": "done" }] } } }. Errors: workflow_validation_failed, workflow_slug_taken (call workflow_list and pick another slug), workflow_archived, workflow_input_invalid, policy_denied.',
      input: CREATE_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw ?? {};
          if (typeof input === 'object' && input !== null && 'spec' in input) {
            const validation = validateWorkflowSpecWithActions((input as { spec?: unknown }).spec);
            if (!validation.valid) {
              return validationFailedResult(
                'the workflow spec has errors; fix them before creating the definition',
                validation.issues,
              );
            }
          }
          const parsed = CreateWorkflowBodySchema.safeParse(input);
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_create', parsed.error.issues);
          }
          return await deps.port.createWorkflow(scope, parsed.data);
        }),
    }),
    tool('workflow_update', {
      group: 'workflows',
      description:
        'Update an existing workflow definition: workflowId plus at least one of name, description, tags or spec. Omitted fields keep their value; spec replaces the draft spec and is validated before writing (errors return workflow_validation_failed with issues[] and actions). Published versions stay immutable: editing the draft or publishing creates a new version; archive is separate (workflow_archive). Returns { definition }. Run workflow_validate on the new spec first. Errors: workflow_not_found, workflow_archived (restore with workflow_archive archived=false), workflow_validation_failed, workflow_input_invalid, policy_denied.',
      input: UPDATE_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as UpdateInput;
          const { workflowId, ...body } = input;
          const id = z.object({ workflowId: z.string().uuid() }).safeParse({ workflowId });
          if (!id.success) {
            return invalidWorkflowInput('workflow_update', id.error.issues);
          }
          if (body.spec !== undefined) {
            const validation = validateWorkflowSpecWithActions(body.spec);
            if (!validation.valid) {
              return validationFailedResult(
                'the workflow spec has errors; fix them before updating the definition',
                validation.issues,
              );
            }
          }
          const parsed = UpdateWorkflowBodySchema.safeParse(body);
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_update', parsed.error.issues);
          }
          return await deps.port.updateWorkflow(scope, id.data.workflowId, parsed.data);
        }),
    }),
    tool('workflow_validate', {
      group: 'workflows',
      description:
        'Validate a candidate WorkflowSpec object without saving anything. Input MUST be { "spec": { ...WorkflowSpec object... } }: pass spec as a JSON object under the top-level "spec" field — do NOT stringify spec and do NOT wrap arguments in input/arguments. Minimal valid call: { "spec": { "meta": { "name": "Example" }, "graph": { "nodes": [{ "id": "start", "type": "start" }, { "id": "done", "type": "end" }], "edges": [{ "id": "e1", "from": "start", "fromHandle": "out", "to": "done" }] } } }. Returns { valid: boolean, issues: WorkflowValidationIssue[] } where each issue has { path, code, message, severity: error|warning, nodeId?, action? } and action names the exact fix (missing field, allowed node types, handle mapping, loop output shape, etc.). Checks the contract schema, single start / end nodes, unique node/edge ids, handles, reachability, cycles only inside loop bodies, dominating step references, scope variables (item/index/items in foreach; iteration in loop), template syntax (data references only), decision questions/images (1..16 questions, box requires exactly one image data URL or template), end.output templates/literal JSON values, JSON Schema draft 2020-12 + contradictions, and limits (fanout 4096, agent concurrency 1..256, agent calls 1000, loop iterations 1000, nodes 1000 per graph / 4096 total, nesting 16, subflow depth 8, phases). valid=true means no error-severity issues; warnings such as branch_no_default still need a fix before running. Run this before workflow_create/update/publish and fix every error plus branch_no_default. Codes include schema_invalid, duplicate_node_id, edge_endpoint_missing, edge_handle_invalid, edge_ambiguous, start_count, end_count, node_dead_end, graph_cycle, unreachable_node, step_reference_not_preceding, unknown_step_reference, scope_variable_unavailable, template_syntax, template_expression_invalid, limit_*, loop_missing_condition, unknown_phase, unknown_subflow_workflow, branch_no_default.',
      input: VALIDATE_WORKFLOW_INPUT,
      sideEffect: 'pure',
      execute: (raw) =>
        runWorkflowGuard(() => {
          const input = (raw ?? {}) as { spec?: unknown };
          return validateWorkflowSpecWithActions(input.spec);
        }),
    }),
    tool('workflow_publish', {
      group: 'workflows',
      description:
        'Publish a new immutable version and make it the active runnable version. Input { workflowId, spec?, changeNote? }: without spec the current draft spec is published; with spec the replacement is validated and published directly. Validation failures return workflow_validation_failed with issues[] (path/nodeId/action). Published versions never change; later edits create another version. Returns { definition, version }. Run workflow_validate first. Errors: workflow_not_found, workflow_validation_failed, workflow_version_conflict (a newer draft/version exists: re-read workflow_get and reapply the edit), workflow_archived (restore first), workflow_input_invalid, policy_denied.',
      input: PUBLISH_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as PublishInput;
          const { workflowId, ...body } = input;
          if (typeof workflowId !== 'string' || workflowId.length === 0) {
            return invalidWorkflowInput('workflow_publish', [
              { path: ['workflowId'], message: 'workflowId is required', code: 'invalid_type' },
            ]);
          }
          if (body.spec !== undefined) {
            const validation = validateWorkflowSpecWithActions(body.spec);
            if (!validation.valid) {
              return validationFailedResult(
                'the replacement spec has errors; fix them before publishing',
                validation.issues,
              );
            }
          }
          const parsed = PublishWorkflowBodySchema.safeParse(body);
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_publish', parsed.error.issues);
          }
          return await deps.port.publishWorkflow(scope, workflowId, parsed.data);
        }),
    }),
    tool('workflow_archive', {
      group: 'workflows',
      description:
        'Archive or restore a workflow definition: archived=true (default) hides it from live lists and blocks new runs without stopping runs already in flight; archived=false restores it. The lifecycle is reversible; existing versions and run history are kept. Returns { definition }. Errors: workflow_not_found, policy_denied.',
      input: ARCHIVE_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as { workflowId: string; archived?: boolean };
          return await deps.port.setWorkflowArchived(
            scope,
            input.workflowId,
            input.archived ?? true,
          );
        }),
    }),
  ];
}
