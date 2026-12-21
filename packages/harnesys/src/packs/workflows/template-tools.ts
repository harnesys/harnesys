import {
  ImportWorkflowBodySchema,
  InstantiateWorkflowTemplateBodySchema,
  ListWorkflowTemplatesQuerySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { WorkflowToolsDeps } from './definition-tools.ts';
import { runWorkflowGuard } from './errors.ts';
import {
  EXPORT_WORKFLOW_INPUT,
  IMPORT_WORKFLOW_INPUT,
  TEMPLATES_LIST_INPUT,
  TEMPLATE_INSTANTIATE_INPUT,
} from './schemas.ts';
import { invalidWorkflowInput, validationFailedResult } from './tool-input.ts';
import { validateWorkflowSpecWithActions } from './validation.ts';

const UUID = z.string().uuid();
const EXPORT_INPUT = z.object({
  workflowId: UUID,
  versionId: UUID.optional(),
});

export function createWorkflowTemplateTools(deps: WorkflowToolsDeps): ToolDefinition[] {
  return [
    tool('workflow_templates_list', {
      group: 'workflows',
      description:
        'List workflow templates available to this organization: bundled starter templates plus org templates. Optional query (name/description substring) and tag filters. Returns { items: WorkflowTemplate[] } with id, source (bundled|org), name, description, tags and spec (WorkflowSpec). Bundled starter ids: bundled:audit-and-verify, bundled:fix-until-check, bundled:parallel-files-worktree, bundled:review-changes, bundled:research-cross-check, bundled:flaky-test-hunt, bundled:deep-research, bundled:human-approval-gate, bundled:pipeline-script-gate, bundled:decision-triage-gate, bundled:confidence-human-escalation. Template specs use placeholder agentIds (11111111-1111-4111-8111-1111111111xx): map them to real agents from agents_list with specOverride before running. Next: workflow_template_instantiate.',
      input: TEMPLATES_LIST_INPUT,
      sideEffect: 'read',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const parsed = ListWorkflowTemplatesQuerySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_templates_list', parsed.error.issues);
          }
          return await deps.port.listTemplates(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('workflow_template_instantiate', {
      group: 'workflows',
      description:
        'Create a new draft workflow definition from a template without modifying the template. Input { templateId (from workflow_templates_list), name?, slug?, description?, tags?, specOverride? }. Omitted name/slug/description/tags come from the template; specOverride replaces the template spec (validated first; use it to swap placeholder agentIds for real agents from agents_list, e.g. template bundled:audit-and-verify uses 11111111-1111-4111-8111-111111111101 for discover/report, ...102 for verify). The new definition is a draft: validate it with workflow_validate and publish with workflow_publish before workflow_run. Returns { definition }. Errors: workflow_template_not_found (call workflow_templates_list for exact ids), workflow_validation_failed with issues[] (path/nodeId/action), workflow_slug_taken, workflow_input_invalid.',
      input: TEMPLATE_INSTANTIATE_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as { templateId?: unknown } & Record<string, unknown>;
          const templateId = input.templateId;
          if (typeof templateId !== 'string' || templateId.trim().length === 0) {
            return invalidWorkflowInput('workflow_template_instantiate', [
              {
                path: ['templateId'],
                message: 'templateId must be a non-empty string from workflow_templates_list',
                code: 'invalid_type',
              },
            ]);
          }
          const body = { ...input };
          delete body.templateId;
          if (body.specOverride !== undefined) {
            const validation = validateWorkflowSpecWithActions(body.specOverride);
            if (!validation.valid) {
              return validationFailedResult(
                'specOverride has errors; fix them before instantiating the template',
                validation.issues,
                ['specOverride'],
              );
            }
          }
          const parsed = InstantiateWorkflowTemplateBodySchema.safeParse(body);
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_template_instantiate', parsed.error.issues);
          }
          return await deps.port.instantiateTemplate(scope, templateId, parsed.data);
        }),
    }),
    tool('workflow_export', {
      group: 'workflows',
      description:
        'Export a workflow definition as a portable WorkflowExportDocument: { format: "harnesys.workflow", version: 1, exportedAt, definition, versions: WorkflowVersion[] (at least the published versions; each with spec, schemas, capabilities and contentHash), dependencies: WorkflowDependencyRef[] (subflow references and referenced workflows) }. Input { workflowId, versionId? }: versionId narrows to one immutable version; omit to export the definition with its published versions (or active version metadata as returned by the server). Secrets are never included — vault references stay as references. Pass the returned document unchanged as `document` to workflow_import on another org/instance. Errors: workflow_not_found, workflow_version_not_found, workflow_input_invalid.',
      input: EXPORT_WORKFLOW_INPUT,
      sideEffect: 'read',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const parsed = EXPORT_INPUT.safeParse(raw ?? {});
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_export', parsed.error.issues);
          }
          return await deps.port.exportWorkflow(
            deps.resolveScope(),
            parsed.data.workflowId,
            parsed.data.versionId,
          );
        }),
    }),
    tool('workflow_import', {
      group: 'workflows',
      description:
        'Import a WorkflowExportDocument produced by workflow_export. Input { document, name?, slug?, agentMapping?, overwrite? }: document is the full exported document (format harnesys.workflow, version 1, definition, versions, dependencies); agentMapping maps exported agentIds to agents in this org (key = old agentId, value = new agentId from agents_list); overwrite=true replaces an existing definition with the same slug/name, otherwise a conflict is refused. The document and every embedded spec are validated before writing; graph/schema errors return workflow_validation_failed with issues[] prefixed under document.versions[i].spec and an action per issue. The imported definition starts as a draft until validated/published. Returns { definition }. Errors: workflow_import_invalid, workflow_validation_failed, workflow_slug_taken, workflow_conflict, workflow_input_invalid, policy_denied.',
      input: IMPORT_WORKFLOW_INPUT,
      sideEffect: 'write',
      execute: (raw) =>
        runWorkflowGuard(async () => {
          const scope = deps.resolveScope();
          const parsed = ImportWorkflowBodySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return invalidWorkflowInput('workflow_import', parsed.error.issues);
          }
          for (const [index, version] of parsed.data.document.versions.entries()) {
            const validation = validateWorkflowSpecWithActions(version.spec);
            if (!validation.valid) {
              return validationFailedResult(
                `document version ${version.versionNumber} has errors; fix them before importing`,
                validation.issues,
                ['document', 'versions', index, 'spec'],
              );
            }
          }
          return await deps.port.importWorkflow(scope, parsed.data);
        }),
    }),
  ];
}
