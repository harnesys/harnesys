import {
  CreateWorkflowBodySchema,
  ImportWorkflowBodySchema,
  PublishWorkflowBodySchema,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import { executeWorkflowList } from './definition-list.ts';
import { validateSubflowLinks } from './definition-subflow-links.ts';
import {
  ArchiveWorkflowToolInputSchema,
  ExportWorkflowToolInputSchema,
  GetWorkflowToolInputSchema,
  PublishWorkflowToolInputSchema,
  UpdateWorkflowToolInputSchema,
  ValidateWorkflowToolInputSchema,
  WORKFLOW_DEF_ACTIONS,
} from './definition-tool-schema.ts';
import { executeWorkflowGet, executeWorkflowUpdate } from './definition-view.ts';
import type { WorkflowsPackPort } from './port.ts';
import { invalidWorkflowInput, validationFailedResult } from './tool-input.ts';
import { validateWorkflowSpecWithActions } from './validation.ts';

export interface WorkflowToolsDeps {
  port: WorkflowsPackPort;
  resolveScope: () => CapabilityScope;
}

type WorkflowDefAction = (typeof WORKFLOW_DEF_ACTIONS)[number];

const LIST_FIELDS = ['query', 'tag', 'status', 'sort', 'limit', 'offset', 'detail'] as const;
const GET_FIELDS = ['workflowId', 'versionId', 'summary', 'nodeIds'] as const;
const CREATE_FIELDS = ['name', 'slug', 'description', 'tags', 'spec'] as const;
const UPDATE_FIELDS = ['workflowId', 'name', 'description', 'tags', 'spec', 'specPatch'] as const;
const VALIDATE_FIELDS = ['spec', 'workflowId'] as const;
const PUBLISH_FIELDS = ['workflowId', 'spec', 'changeNote'] as const;
const ARCHIVE_FIELDS = ['workflowId', 'archived'] as const;
const EXPORT_FIELDS = ['workflowId', 'versionId'] as const;
const IMPORT_FIELDS = ['document', 'name', 'slug', 'agentMapping', 'overwrite'] as const;

function rawObjectOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function pickFields(
  raw: Record<string, unknown>,
  fields: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (raw[field] !== undefined) {
      out[field] = raw[field];
    }
  }
  return out;
}

function hasWorkflowDefAction(value: unknown): value is WorkflowDefAction {
  return typeof value === 'string' && (WORKFLOW_DEF_ACTIONS as readonly string[]).includes(value);
}

function invalidActionError(action: unknown) {
  const shown = JSON.stringify(action) ?? String(action);
  return invalidWorkflowInput('workflow_def', [
    {
      path: ['action'],
      message: `unknown action: ${shown}; valid actions: ${WORKFLOW_DEF_ACTIONS.join(', ')}. Use action "list" to list definitions, "get" to read one, "create" to draft a new definition, "update" to edit metadata or the draft spec, "validate" to check a WorkflowSpec without saving, "publish" to publish an immutable version, "archive" to archive or restore a definition, "export" to export a definition, or "import" to import a WorkflowExportDocument.`,
      code: 'invalid_value',
    },
  ]);
}

async function executeWorkflowCreate(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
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
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  return await deps.port.createWorkflow(scope, parsed.data);
}

interface PublishInput {
  workflowId: string;
  spec?: unknown;
  changeNote?: string;
}

async function executeWorkflowPublish(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const input = (raw ?? {}) as PublishInput;
  const { workflowId, ...body } = input;
  if (typeof workflowId !== 'string' || workflowId.length === 0) {
    return invalidWorkflowInput('workflow_def', [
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
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  return await deps.port.publishWorkflow(scope, workflowId, parsed.data);
}

async function executeWorkflowValidate(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const parsed = ValidateWorkflowToolInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  const input = parsed.data;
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
}

async function executeWorkflowArchive(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const parsed = ArchiveWorkflowToolInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  return await deps.port.setWorkflowArchived(
    deps.resolveScope(),
    parsed.data.workflowId,
    parsed.data.archived ?? true,
  );
}

async function executeWorkflowExport(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const parsed = ExportWorkflowToolInputSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  return await deps.port.exportWorkflow(
    deps.resolveScope(),
    parsed.data.workflowId,
    parsed.data.versionId,
  );
}

async function executeWorkflowImport(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const parsed = ImportWorkflowBodySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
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
}

export async function executeWorkflowDef(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const input = rawObjectOf(raw);
  const action = input.action;
  if (!hasWorkflowDefAction(action)) {
    return invalidActionError(action);
  }
  if (action === 'list') {
    return await executeWorkflowList(deps, pickFields(input, LIST_FIELDS));
  }
  if (action === 'get') {
    const parsed = GetWorkflowToolInputSchema.safeParse(pickFields(input, GET_FIELDS));
    if (!parsed.success) {
      return invalidWorkflowInput('workflow_def', parsed.error.issues);
    }
    return await executeWorkflowGet(deps, parsed.data);
  }
  if (action === 'create') {
    return await executeWorkflowCreate(deps, pickFields(input, CREATE_FIELDS));
  }
  if (action === 'update') {
    const parsed = UpdateWorkflowToolInputSchema.safeParse(pickFields(input, UPDATE_FIELDS));
    if (!parsed.success) {
      return invalidWorkflowInput('workflow_def', parsed.error.issues);
    }
    return await executeWorkflowUpdate(deps, parsed.data);
  }
  if (action === 'validate') {
    return await executeWorkflowValidate(deps, pickFields(input, VALIDATE_FIELDS));
  }
  if (action === 'publish') {
    const parsed = PublishWorkflowToolInputSchema.safeParse(pickFields(input, PUBLISH_FIELDS));
    if (!parsed.success) {
      return invalidWorkflowInput('workflow_def', parsed.error.issues);
    }
    return await executeWorkflowPublish(deps, parsed.data);
  }
  if (action === 'archive') {
    return await executeWorkflowArchive(deps, pickFields(input, ARCHIVE_FIELDS));
  }
  if (action === 'export') {
    return await executeWorkflowExport(deps, pickFields(input, EXPORT_FIELDS));
  }
  return await executeWorkflowImport(deps, pickFields(input, IMPORT_FIELDS));
}
