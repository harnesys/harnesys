import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { executeWorkflowDef, type WorkflowToolsDeps } from './definition-actions.ts';
import { WORKFLOW_DEF_INPUT } from './definition-tool-schema.ts';
import { runWorkflowGuard } from './errors.ts';

export type { WorkflowToolsDeps } from './definition-actions.ts';

function actionOf(raw: unknown): unknown {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as { action?: unknown }).action
    : undefined;
}

function sideEffectForAction(action: unknown): SideEffect {
  if (action === 'list' || action === 'get' || action === 'export') {
    return 'read';
  }
  if (action === 'validate') {
    return 'pure';
  }
  if (
    action === 'create' ||
    action === 'update' ||
    action === 'publish' ||
    action === 'archive' ||
    action === 'import'
  ) {
    return 'write';
  }
  return 'read';
}

export function createWorkflowDefinitionTools(deps: WorkflowToolsDeps): ToolDefinition[] {
  return [
    tool('workflow_def', {
      group: 'workflows',
      description:
        'Manage workflow definitions by action (flat schema: action plus action-specific fields). ' +
        'action "list" (read): list definitions with filters (query: name/description/slug/tags substring, tag, status draft|active|archived; live definitions are listed by default and archived ones only with status="archived"), sort (updated_desc default, updated_asc, created_desc, created_asc, name_asc, name_desc; ties broken by id), pagination (limit 1..200 default 50, offset default 0) and detail (default false). Returns { items, count, total, offset, limit, nextOffset? } where total is filtered count before pagination and nextOffset appears only when more rows remain; default items are compact summary rows { id, slug, name, description, tags, status, activeVersionId, draftVersionId, latestVersionNumber, versionCount, runCount, createdAt, updatedAt } without specs, detail:true returns full WorkflowDefinition rows. ' +
        'action "get" (read): read one definition by workflowId, including activeVersion and draft (full WorkflowSpec, inputSchema, outputSchema, capabilities, contentHash, version metadata); versionId also returns that immutable version. Large responses (>~24k chars) auto-project specs to specSummary with autoProjected:true, originalChars and hint so output never clips; pass summary:true for compact metadata + specSummary, or nodeIds:[...] to project specs to selected nodes and edges between them (projection { nodeIds, matchedNodeIds, omittedNodes }); nodeIds and summary are mutually exclusive. Returns { definition, version?, specSummary?, projection?, autoProjected?, hint? }. Use before update/publish/run and to inspect inputSchema. ' +
        'action "create" (write): create a draft definition from a WorkflowSpec (schemaVersion 1): name (required), optional slug (lowercase a-z/0-9/-, max 64, derived from name when omitted), description, tags and required spec (JSON object, never a string). Validates the spec before writing and returns { definition }; run action "validate" first and fix every error plus branch_no_default warnings. A new definition has no published version until action "publish". ' +
        'action "update" (write): workflowId plus at least one of name, description, tags, spec or specPatch. Omitted fields keep their value; spec replaces the draft spec; specPatch is an RFC 6902 JSON Patch array applied to the current draft spec (active spec when no draft exists), e.g. [{ op: "replace", path: "/graph/nodes/4/prompt", value: "..." }]; replace upserts object fields (array indices must exist); spec and specPatch are mutually exclusive. The resulting spec is validated before writing; returns { definition }. Published versions stay immutable; run action "validate" first. ' +
        'action "validate" (pure): validate a candidate WorkflowSpec without saving anything. Pass spec as a JSON object under the top-level spec field (do not stringify it or wrap arguments in input/arguments); optional workflowId supplies existing-workflow context like update/publish (a direct self-reference is allowed; mutual subflow cycles are caught); omit it for a new spec. Returns { valid, issues } where each issue is { path, code, message, severity: error|warning, nodeId?, action? }; checks contract schema, start/end and graph rules, handles, reachability/cycles, dominating step references, scope variables, templates, decision questions/images, JSON Schema, limits and organization subflow links (unknown_subflow_workflow, subflow_version_missing, subflow_cycle). valid=true means no error-severity issues; fix every error plus branch_no_default warnings. ' +
        'action "publish" (write): publish a new immutable version and make it active. Input { workflowId, spec?, changeNote? }: without spec the current draft spec is published; with spec the replacement is validated and published directly. Validation failures return workflow_validation_failed with issues[] (path/nodeId/action). Published versions never change; later edits create another version. Returns { definition, version }. Run action "validate" first. ' +
        'action "archive" (write): archive (archived=true default) or restore (archived=false) a definition; archiving hides it from live lists and blocks new runs without stopping runs already in flight, and is reversible (versions and run history kept). Returns { definition, activeRunIds } where activeRunIds are non-terminal runs left running (stop them with workflow_run_admin action "stop" if needed). ' +
        'action "export" (read): export a definition as a portable WorkflowExportDocument { format: "harnesys.workflow", version: 1, exportedAt, definition, versions, dependencies } (secrets never included; vault references stay as references). Input { workflowId, versionId? }: versionId narrows to one immutable version; omit to export the definition with its published versions. Pass the returned document unchanged as document to action "import". ' +
        'action "import" (write): import a WorkflowExportDocument produced by action "export". Input { document, name?, slug?, agentMapping?, overwrite? }: agentMapping maps exported agentIds to agents in this org (key = old agentId, value = new agentId from agents_list); slug defaults to the exported slug, but when a new name is provided without slug the slug is derived from that name; overwrite=true replaces an existing definition with the same slug, otherwise the conflict is refused. The document and every embedded spec are validated before writing; graph/schema errors return workflow_validation_failed with issues[] prefixed under document.versions[i].spec; the final name is written into spec.meta.name of every imported version; imported definitions keep exported state and version metadata. Returns { definition, idMapping } where idMapping maps old definition/version ids to newly created ids. ' +
        'list/get/export are reads; validate is pure; create/update/publish/archive/import are writes. Unknown action returns workflow_input_invalid naming the valid actions. Errors: workflow_validation_failed, workflow_not_found, workflow_version_not_found, workflow_slug_taken, workflow_conflict, workflow_archived, workflow_version_conflict, no_draft_version, workflow_import_invalid, workflow_input_invalid, policy_denied. Load the workflow-authoring skill (references/tools.md).',
      input: WORKFLOW_DEF_INPUT,
      sideEffect: 'write',
      sideEffectFor: (input) => sideEffectForAction(actionOf(input)),
      execute: (raw) => runWorkflowGuard(async () => await executeWorkflowDef(deps, raw)),
    }),
  ];
}
