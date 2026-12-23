import {
  CreateWorkflowBodySchema,
  type ListWorkflowsQuery,
  PublishWorkflowBodySchema,
  type WorkflowDefinition,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { CapabilityScope } from '../../domain/pack.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { validateSubflowLinks } from './definition-subflow-links.ts';
import { executeWorkflowGet, executeWorkflowUpdate } from './definition-view.ts';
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
        'Read one workflow definition by id, including activeVersion and draft (full WorkflowSpec, inputSchema, outputSchema, capabilities, contentHash, version metadata). Pass versionId to also return that immutable version. Responses whose full serialization exceeds ~24k chars are auto-projected: specs are replaced by specSummary and the result carries autoProjected:true, originalChars and a hint, so output never clips. Use summary:true for always-compact metadata + specSummary, or nodeIds:[...] to project specs to selected nodes and edges between them (adds projection { matchedNodeIds, omittedNodes }); nodeIds and summary are mutually exclusive. Returns { definition, version?, specSummary?, projection?, autoProjected?, hint? }. Use it before workflow_update/workflow_publish/workflow_run, and to inspect inputSchema before passing inputs. Edit large specs with workflow_update specPatch instead of resending them. Errors: workflow_not_found (call workflow_list for exact ids), workflow_version_not_found, workflow_input_invalid.',
      input: GET_WORKFLOW_INPUT,
      sideEffect: 'read',
      execute: (raw) => runWorkflowGuard(async () => await executeWorkflowGet(deps, raw)),
    }),
    tool('workflow_create', {
      group: 'workflows',
      description:
        'Create a workflow definition as a draft from a WorkflowSpec (schemaVersion 1). Input: name (required), optional slug (lowercase a-z/0-9/-, max 64 chars, derived from name when omitted), description, tags and spec (required JSON object; minimal example in the spec field description). Validates the spec before writing and returns { definition }; always run workflow_validate first and fix every error plus branch_no_default warnings. Spec fields, node types (including leaf decision nodes), graph/handle rules, templates/expressions, loop outputs and limits are in the workflow-authoring skill references/spec-reference.md; start from references/skeletons.md. A new definition has no published version until workflow_publish (workflow_run fails version_not_published). Errors: workflow_validation_failed (issues[] with path, nodeId, action), workflow_slug_taken (call workflow_list and pick another slug), workflow_archived, workflow_input_invalid, policy_denied. Load the workflow-authoring skill (references/tools.md).',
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
        'Update an existing workflow definition: workflowId plus at least one of name, description, tags, spec or specPatch. Omitted fields keep their value; spec replaces the draft spec; specPatch is an RFC 6902 JSON Patch array applied to the current draft spec (active spec when no draft exists), e.g. [{ op: "replace", path: "/graph/nodes/4/prompt", value: "..." }]; replace upserts object fields (array indices must exist). spec and specPatch are mutually exclusive. The resulting spec is validated before writing (errors return workflow_validation_failed with issues[] and actions; patch errors return workflow_input_invalid with details.issues). Published versions stay immutable: editing the draft or publishing creates a new version; archive is separate (workflow_archive). Returns { definition }. Run workflow_validate on the new spec first. Errors: workflow_not_found, workflow_archived (restore with workflow_archive archived=false), workflow_validation_failed, workflow_input_invalid, policy_denied.',
      input: UPDATE_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) => runWorkflowGuard(async () => await executeWorkflowUpdate(deps, raw)),
    }),
    tool('workflow_validate', {
      group: 'workflows',
      description:
        'Validate a candidate WorkflowSpec without saving anything; run it before workflow_create, workflow_update or workflow_publish and fix every error plus branch_no_default warnings. Input MUST be { spec, workflowId? }: pass spec as a JSON object under the top-level spec field — do not stringify it or wrap arguments in input/arguments. Optional workflowId supplies the existing-workflow context used by update/publish (a direct self-reference is allowed; mutual subflow cycles are caught); omit it for a new spec. Returns { valid, issues } where each issue is { path, code, message, severity: error|warning, nodeId?, action? } and action names the fix. Checks the contract schema, start/end and graph rules, handles, reachability and cycles, dominating step references, scope variables, templates, decision questions/images, JSON Schema, limits, and organization subflow links (unknown_subflow_workflow, subflow_version_missing, subflow_cycle). valid=true means no error-severity issues. Load the workflow-authoring skill (references/tools.md, references/troubleshooting.md) for the full contract, issue codes and fixes.',
      input: VALIDATE_WORKFLOW_INPUT,
      sideEffect: 'pure',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const input = (raw ?? {}) as { spec?: unknown; workflowId?: string };
          const validation = validateWorkflowSpecWithActions(input.spec);
          if (!validation.valid) {
            return validation;
          }
          const linkIssues = await validateSubflowLinks(
            deps,
            input.spec,
            input.workflowId === undefined ? {} : { workflowId: input.workflowId },
          );
          if (linkIssues.length === 0) {
            return validation;
          }
          return {
            valid: !linkIssues.some((issue) => issue.severity !== 'warning'),
            issues: [...validation.issues, ...linkIssues],
          };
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
        'Archive or restore a workflow definition: archived=true (default) hides it from live lists and blocks new runs without stopping runs already in flight; archived=false restores it. The lifecycle is reversible; existing versions and run history are kept. Returns { definition, activeRunIds }: non-terminal runs left running by archive (or still active on restore) are listed so the caller can stop them explicitly with workflow_control. Errors: workflow_not_found, policy_denied.',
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
