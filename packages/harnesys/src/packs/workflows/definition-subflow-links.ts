import {
  type WorkflowDefinition,
  WorkflowSpecSchema,
  type WorkflowValidationIssue,
  type WorkflowVersion,
} from '@harnesys/contracts';
import {
  findSubflowCycle,
  type ResolvedSubflowTarget,
} from '../../application/workflows/subflow-cycle.ts';
import { collectWorkflowSubflowRefsWithPaths } from '../../application/workflows/subflow-refs.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { WorkflowsPackPort } from './port.ts';
import { withIssueAction } from './validation.ts';

export interface WorkflowSubflowLinkDeps {
  port: WorkflowsPackPort;
  resolveScope: () => CapabilityScope;
}

function isArchivedDefinition(definition: WorkflowDefinition): boolean {
  return definition.status === 'archived' || (definition.archivedAt ?? null) !== null;
}

function hasPublishedActiveVersion(definition: WorkflowDefinition): boolean {
  if (definition.activeVersionId === null) {
    return false;
  }
  if (definition.activeVersion !== undefined) {
    return definition.activeVersion !== null && definition.activeVersion.status === 'published';
  }
  return true;
}

function issue(
  nodeId: string,
  nodePath: Array<string | number>,
  field: 'workflowId' | 'versionId',
  code: string,
  message: string,
): WorkflowValidationIssue {
  return withIssueAction({
    path: [...nodePath, field],
    code,
    message,
    severity: 'error',
    nodeId,
  });
}

async function linkIssueForRef(
  deps: WorkflowSubflowLinkDeps,
  scope: CapabilityScope,
  ref: {
    nodeId: string;
    workflowId: string;
    versionId?: string;
    nodePath: Array<string | number>;
  },
  options: WorkflowSubflowLinkValidationOptions = {},
): Promise<WorkflowValidationIssue | null> {
  let definition: WorkflowDefinition;
  try {
    definition = (await deps.port.getWorkflow(scope, ref.workflowId)).definition;
  } catch {
    return issue(
      ref.nodeId,
      ref.nodePath,
      'workflowId',
      'unknown_subflow_workflow',
      `subflow "${ref.nodeId}" links to unknown workflow "${ref.workflowId}"`,
    );
  }
  if (isArchivedDefinition(definition)) {
    return issue(
      ref.nodeId,
      ref.nodePath,
      'workflowId',
      'unknown_subflow_workflow',
      `subflow "${ref.nodeId}" links to archived workflow "${ref.workflowId}"`,
    );
  }
  const isSelf = options.workflowId !== undefined && ref.workflowId === options.workflowId;
  if (ref.versionId !== undefined) {
    let version: WorkflowVersion | undefined;
    try {
      version = (await deps.port.getWorkflowVersion(scope, ref.workflowId, ref.versionId)).version;
    } catch {
      version = undefined;
    }
    if (version === undefined) {
      return issue(
        ref.nodeId,
        ref.nodePath,
        'versionId',
        'subflow_version_missing',
        `subflow "${ref.nodeId}" references missing version "${ref.versionId}" of workflow "${ref.workflowId}"`,
      );
    }
    if (!isSelf && version.status !== 'published') {
      return issue(
        ref.nodeId,
        ref.nodePath,
        'versionId',
        'subflow_version_missing',
        `subflow "${ref.nodeId}" references unpublished version "${ref.versionId}" of workflow "${ref.workflowId}"; publish it first`,
      );
    }
    return null;
  }
  if (!isSelf && !hasPublishedActiveVersion(definition)) {
    return issue(
      ref.nodeId,
      ref.nodePath,
      'workflowId',
      'unknown_subflow_workflow',
      `subflow "${ref.nodeId}" links to workflow "${ref.workflowId}" which has no published version; publish it first`,
    );
  }
  return null;
}

async function resolvePublishedTarget(
  deps: WorkflowSubflowLinkDeps,
  scope: CapabilityScope,
  workflowId: string,
  versionId: string | undefined,
): Promise<ResolvedSubflowTarget | null> {
  let definition: WorkflowDefinition;
  try {
    definition = (await deps.port.getWorkflow(scope, workflowId)).definition;
  } catch {
    return null;
  }
  if (isArchivedDefinition(definition)) {
    return null;
  }
  try {
    let version: WorkflowVersion;
    if (versionId !== undefined) {
      version = (await deps.port.getWorkflowVersion(scope, workflowId, versionId)).version;
    } else if (
      definition.activeVersion !== undefined &&
      definition.activeVersion !== null &&
      definition.activeVersion.status === 'published'
    ) {
      version = definition.activeVersion;
    } else if (definition.activeVersionId !== null) {
      version = (await deps.port.getWorkflowVersion(scope, workflowId, definition.activeVersionId))
        .version;
    } else {
      return null;
    }
    if (version.status !== 'published') {
      return null;
    }
    return { workflowId, versionId: version.id, spec: version.spec };
  } catch {
    return null;
  }
}

function createTargetResolver(
  deps: WorkflowSubflowLinkDeps,
  scope: CapabilityScope,
): (workflowId: string, versionId: string | undefined) => Promise<ResolvedSubflowTarget | null> {
  const cache = new Map<string, Promise<ResolvedSubflowTarget | null>>();
  return async (workflowId, versionId) => {
    const key = `${workflowId}:${versionId ?? ''}`;
    const existing = cache.get(key);
    if (existing !== undefined) {
      return await existing;
    }
    const pending = resolvePublishedTarget(deps, scope, workflowId, versionId);
    cache.set(key, pending);
    return await pending;
  };
}

export interface WorkflowSubflowLinkValidationOptions {
  /** Workflow being updated; enables self/cycle checks identical to update/publish. */
  workflowId?: string;
}

export async function validateSubflowLinks(
  deps: WorkflowSubflowLinkDeps,
  spec: unknown,
  options: WorkflowSubflowLinkValidationOptions = {},
): Promise<WorkflowValidationIssue[]> {
  const parsed = WorkflowSpecSchema.safeParse(spec);
  if (!parsed.success) {
    return [];
  }
  const refs = collectWorkflowSubflowRefsWithPaths(parsed.data);
  if (refs.length === 0) {
    return [];
  }
  const scope = deps.resolveScope();
  const resolve = createTargetResolver(deps, scope);
  const issues: WorkflowValidationIssue[] = [];
  for (const ref of refs) {
    const linkIssue = await linkIssueForRef(deps, scope, ref, options);
    if (linkIssue !== null) {
      issues.push(linkIssue);
      continue;
    }
    const cycle = await findSubflowCycle({
      ref,
      resolve,
      ...(options.workflowId === undefined ? {} : { currentWorkflowId: options.workflowId }),
    });
    if (cycle !== null) {
      issues.push(
        issue(
          ref.nodeId,
          ref.nodePath,
          'workflowId',
          'subflow_cycle',
          `subflow "${ref.nodeId}" creates a subflow cycle: ${cycle.chain.join(' -> ')}`,
        ),
      );
    }
  }
  return issues;
}
