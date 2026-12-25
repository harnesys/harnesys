import {
  UpdateWorkflowBodySchema,
  type WorkflowDefinition,
  type WorkflowSpec,
  type WorkflowVersion,
} from '@harnesys/contracts';
import { z } from 'zod';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { WorkflowToolsDeps } from './definition-tools.ts';
import { applyJsonPatch, type JsonPatchOperation, SpecPatchError } from './spec-patch.ts';
import {
  projectWorkflowSpec,
  stripSpecFromVersion,
  stripSpecsFromDefinition,
  summarizeWorkflowSpec,
} from './spec-projection.ts';
import { invalidWorkflowInput, validationFailedResult } from './tool-input.ts';
import { validateWorkflowSpecWithActions } from './validation.ts';

const GET_WORKFLOW_INLINE_MAX_CHARS = 24_000;
const INLINE_CLIP_CHARS = 30_000;

interface GetWorkflowInput {
  workflowId: string;
  versionId?: string;
  summary?: boolean;
  nodeIds?: string[];
}

interface UpdateInput {
  workflowId: string;
  name?: string;
  description?: string;
  tags?: string[];
  spec?: unknown;
  specPatch?: JsonPatchOperation[];
}

function projectedVersionSpec(
  version: WorkflowVersion | null | undefined,
  nodeIds: readonly string[],
): { matched: string[]; omitted: number } {
  if (version === null || version === undefined) {
    return { matched: [], omitted: 0 };
  }
  const projected = projectWorkflowSpec(version.spec, nodeIds);
  version.spec = projected.spec;
  return { matched: projected.matchedNodeIds, omitted: projected.omittedNodes };
}

function summaryView(
  definition: WorkflowDefinition,
  fetchedVersion: WorkflowVersion | undefined,
  baseSpec: WorkflowSpec | undefined,
) {
  return {
    definition: stripSpecsFromDefinition(definition),
    ...(fetchedVersion === undefined ? {} : { version: stripSpecFromVersion(fetchedVersion) }),
    ...(baseSpec === undefined ? {} : { specSummary: summarizeWorkflowSpec(baseSpec) }),
  };
}

function projectView(
  definition: WorkflowDefinition,
  fetchedVersion: WorkflowVersion | undefined,
  nodeIds: string[],
) {
  const active = projectedVersionSpec(definition.activeVersion, nodeIds);
  const draft = projectedVersionSpec(definition.draft, nodeIds);
  const matchedNodeIds = [...new Set([...active.matched, ...draft.matched])].sort();
  const omittedNodes = Math.max(active.omitted, draft.omitted);
  const version =
    fetchedVersion === undefined
      ? undefined
      : {
          ...fetchedVersion,
          spec: projectWorkflowSpec(fetchedVersion.spec, nodeIds).spec,
        };
  return {
    definition,
    ...(version === undefined ? {} : { version }),
    projection: { nodeIds, matchedNodeIds, omittedNodes },
  };
}

function autoProjectView(
  definition: WorkflowDefinition,
  fetchedVersion: WorkflowVersion | undefined,
  baseSpec: WorkflowSpec | undefined,
  serializedChars: number,
) {
  return {
    ...summaryView(definition, fetchedVersion, baseSpec),
    autoProjected: true,
    originalChars: serializedChars,
    hint: `Full specs were auto-projected because the response was ${serializedChars} chars (tool output clips above ${INLINE_CLIP_CHARS}). Call workflow_def action "get" with nodeIds:[...] to read selected nodes, or summary:true for only the overview; edit large specs with workflow_def action "update" specPatch instead of resending the whole spec.`,
  };
}

function fullView(definition: WorkflowDefinition, fetchedVersion: WorkflowVersion | undefined) {
  return fetchedVersion === undefined ? { definition } : { definition, version: fetchedVersion };
}

function baseSpecOf(
  definition: WorkflowDefinition,
  fetchedVersion: WorkflowVersion | undefined,
): WorkflowSpec | undefined {
  return fetchedVersion?.spec ?? definition.draft?.spec ?? definition.activeVersion?.spec;
}

export async function executeWorkflowGet(deps: WorkflowToolsDeps, raw: unknown): Promise<unknown> {
  const scope = deps.resolveScope();
  const input = (raw ?? {}) as GetWorkflowInput;
  if (input.summary === true && input.nodeIds !== undefined) {
    return invalidWorkflowInput('workflow_def', [
      { path: ['summary'], message: 'summary and nodeIds cannot be combined', code: 'custom' },
    ]);
  }
  const response = await deps.port.getWorkflow(scope, input.workflowId);
  const fetchedVersion =
    input.versionId === undefined
      ? undefined
      : (await deps.port.getWorkflowVersion(scope, input.workflowId, input.versionId)).version;
  if (input.summary === true) {
    return summaryView(
      response.definition,
      fetchedVersion,
      baseSpecOf(response.definition, fetchedVersion),
    );
  }
  if (input.nodeIds !== undefined) {
    return projectView(response.definition, fetchedVersion, input.nodeIds);
  }
  const full = fullView(response.definition, fetchedVersion);
  const serializedChars = JSON.stringify(full).length;
  if (serializedChars <= GET_WORKFLOW_INLINE_MAX_CHARS) {
    return full;
  }
  return autoProjectView(
    response.definition,
    fetchedVersion,
    baseSpecOf(response.definition, fetchedVersion),
    serializedChars,
  );
}

async function patchedSpecOf(
  deps: WorkflowToolsDeps,
  scope: CapabilityScope,
  workflowId: string,
  specPatch: readonly JsonPatchOperation[],
): Promise<{ ok: true; spec: unknown } | { ok: false; result: unknown }> {
  const current = await deps.port.getWorkflow(scope, workflowId);
  const baseSpec = current.definition.draft?.spec ?? current.definition.activeVersion?.spec;
  if (baseSpec === undefined) {
    return {
      ok: false,
      result: invalidWorkflowInput('workflow_def', [
        {
          path: ['specPatch'],
          message: 'workflow has no draft or active spec to patch; pass a full spec instead',
          code: 'custom',
        },
      ]),
    };
  }
  try {
    return { ok: true, spec: applyJsonPatch(baseSpec, specPatch) };
  } catch (error) {
    if (error instanceof SpecPatchError) {
      return {
        ok: false,
        result: invalidWorkflowInput('workflow_def', [
          { path: ['specPatch', error.index], message: error.message, code: 'invalid_patch' },
        ]),
      };
    }
    throw error;
  }
}

function validatedSpecOrFailure(spec: unknown, message: string): unknown | undefined {
  const validation = validateWorkflowSpecWithActions(spec);
  if (validation.valid) {
    return undefined;
  }
  return validationFailedResult(message, validation.issues);
}

export async function executeWorkflowUpdate(
  deps: WorkflowToolsDeps,
  raw: unknown,
): Promise<unknown> {
  const scope = deps.resolveScope();
  const input = (raw ?? {}) as UpdateInput;
  const { workflowId, specPatch, ...body } = input;
  const id = z.object({ workflowId: z.string().uuid() }).safeParse({ workflowId });
  if (!id.success) {
    return invalidWorkflowInput('workflow_def', id.error.issues);
  }
  if (specPatch !== undefined && body.spec !== undefined) {
    return invalidWorkflowInput('workflow_def', [
      {
        path: ['specPatch'],
        message: 'provide either spec or specPatch, not both',
        code: 'custom',
      },
    ]);
  }
  if (specPatch !== undefined) {
    const patched = await patchedSpecOf(deps, scope, id.data.workflowId, specPatch);
    if (!patched.ok) {
      return patched.result;
    }
    body.spec = patched.spec;
  }
  if (body.spec !== undefined) {
    const failure = validatedSpecOrFailure(
      body.spec,
      'the workflow spec has errors; fix them before updating the definition',
    );
    if (failure !== undefined) {
      return failure;
    }
  }
  const parsed = UpdateWorkflowBodySchema.safeParse(body);
  if (!parsed.success) {
    return invalidWorkflowInput('workflow_def', parsed.error.issues);
  }
  return await deps.port.updateWorkflow(scope, id.data.workflowId, parsed.data);
}
