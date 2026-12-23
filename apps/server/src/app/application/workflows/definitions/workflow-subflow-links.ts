import type {
  WorkflowDefinition,
  WorkflowSpec,
  WorkflowValidationIssue,
  WorkflowVersion,
} from '@harnesys/contracts';
import type { LocatedWorkflowSubflowRef, ResolvedSubflowTarget } from 'harnesys';
import { collectWorkflowSubflowRefsWithPaths, findSubflowCycle } from 'harnesys';
import type { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';

export interface WorkflowSubflowLinkValidationOptions {
  /** Workflow being updated/published; direct self-references are allowed. */
  currentWorkflowId?: string;
}

function isArchived(definition: WorkflowDefinition): boolean {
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

function linkIssue(
  nodeId: string,
  nodePath: Array<string | number>,
  field: 'workflowId' | 'versionId',
  code: string,
  message: string,
): WorkflowValidationIssue {
  return {
    path: [...nodePath, field],
    code,
    message,
    severity: 'error',
    nodeId,
  };
}

async function versionLinkIssue(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  ref: LocatedWorkflowSubflowRef,
  isSelf: boolean,
): Promise<WorkflowValidationIssue | null> {
  const versionId = ref.versionId ?? '';
  const version = await repository.getVersion(orgId, ref.workflowId, versionId);
  if (version === null) {
    return linkIssue(
      ref.nodeId,
      ref.nodePath,
      'versionId',
      'subflow_version_missing',
      `subflow "${ref.nodeId}" references missing version "${versionId}" of workflow "${ref.workflowId}"`,
    );
  }
  if (!isSelf && version.status !== 'published') {
    return linkIssue(
      ref.nodeId,
      ref.nodePath,
      'versionId',
      'subflow_version_missing',
      `subflow "${ref.nodeId}" references unpublished version "${versionId}" of workflow "${ref.workflowId}"; publish it first`,
    );
  }
  return null;
}

async function linkIssueForRef(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  ref: LocatedWorkflowSubflowRef,
  options: WorkflowSubflowLinkValidationOptions,
): Promise<WorkflowValidationIssue | null> {
  const definition = await repository.getDefinition(orgId, ref.workflowId);
  if (definition === null) {
    return linkIssue(
      ref.nodeId,
      ref.nodePath,
      'workflowId',
      'unknown_subflow_workflow',
      `subflow "${ref.nodeId}" links to unknown workflow "${ref.workflowId}"`,
    );
  }
  if (isArchived(definition)) {
    return linkIssue(
      ref.nodeId,
      ref.nodePath,
      'workflowId',
      'unknown_subflow_workflow',
      `subflow "${ref.nodeId}" links to archived workflow "${ref.workflowId}"`,
    );
  }
  const isSelf =
    options.currentWorkflowId !== undefined && ref.workflowId === options.currentWorkflowId;
  if (ref.versionId !== undefined) {
    return await versionLinkIssue(repository, orgId, ref, isSelf);
  }
  if (!isSelf && !hasPublishedActiveVersion(definition)) {
    return linkIssue(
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
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  workflowId: string,
  versionId: string | undefined,
): Promise<ResolvedSubflowTarget | null> {
  const definition = await repository.getDefinition(orgId, workflowId);
  if (definition === null || isArchived(definition)) {
    return null;
  }
  let version: WorkflowVersion | null;
  if (versionId !== undefined) {
    version = await repository.getVersion(orgId, workflowId, versionId);
  } else if (definition.activeVersion !== undefined) {
    version = definition.activeVersion;
  } else if (definition.activeVersionId !== null) {
    version = await repository.getVersion(orgId, workflowId, definition.activeVersionId);
  } else {
    version = null;
  }
  if (version === null || version.status !== 'published') {
    return null;
  }
  return { workflowId, versionId: version.id, spec: version.spec };
}

function createTargetResolver(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
): (workflowId: string, versionId: string | undefined) => Promise<ResolvedSubflowTarget | null> {
  const cache = new Map<string, Promise<ResolvedSubflowTarget | null>>();
  return async (workflowId, versionId) => {
    const key = `${workflowId}:${versionId ?? ''}`;
    const existing = cache.get(key);
    if (existing !== undefined) {
      return await existing;
    }
    const pending = resolvePublishedTarget(repository, orgId, workflowId, versionId);
    cache.set(key, pending);
    return await pending;
  };
}

/**
 * Validates subflow references against the organization's workflow definitions:
 * referenced workflows must exist and be published (self-references during
 * update/publish are allowed), explicit versionId pins must exist and be
 * published, and resolved published dependency chains must be acyclic.
 */
export async function workflowSubflowLinkIssues(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  spec: WorkflowSpec,
  options: WorkflowSubflowLinkValidationOptions = {},
): Promise<WorkflowValidationIssue[]> {
  const issues: WorkflowValidationIssue[] = [];
  const resolve = createTargetResolver(repository, orgId);
  for (const ref of collectWorkflowSubflowRefsWithPaths(spec)) {
    const issue = await linkIssueForRef(repository, orgId, ref, options);
    if (issue !== null) {
      issues.push(issue);
      continue;
    }
    const cycle = await findSubflowCycle({
      ref,
      resolve,
      ...(options.currentWorkflowId === undefined
        ? {}
        : { currentWorkflowId: options.currentWorkflowId }),
    });
    if (cycle !== null) {
      issues.push(
        linkIssue(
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
