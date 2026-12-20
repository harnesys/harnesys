import { Injectable } from '@harnesys/brix';
import {
  WORKFLOW_EXPORT_FORMAT,
  WORKFLOW_EXPORT_VERSION,
  type WorkflowDependencyRef,
  type WorkflowExportDocument,
  WorkflowExportDocumentSchema,
  type WorkflowSpec,
  type WorkflowVersion,
} from '@harnesys/contracts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { collectWorkflowSubflowRefs } from '../../../domain/workflow/definition/workflow-export.ts';
import { requireWorkflowDefinition } from './workflow.helpers.ts';

export interface ExportWorkflowRequest {
  orgId: string;
  workflowId: string;
}

interface DependencyCandidate {
  workflowId: string;
  versionId?: string;
}

@Injectable()
export class ExportWorkflowUseCase {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {}

  async execute(request: ExportWorkflowRequest): Promise<WorkflowExportDocument> {
    const definition = await requireWorkflowDefinition(
      this.repository,
      request.orgId,
      request.workflowId,
    );
    const versions = sortVersionsAscending(
      await this.repository.listVersions(request.orgId, request.workflowId),
    );
    if (versions.length === 0) {
      throw new WorkflowConflict('workflow_has_no_versions', {
        workflowId: request.workflowId,
      });
    }
    const dependencies = await this.resolveDependencies(request.orgId, versions);
    return WorkflowExportDocumentSchema.parse({
      format: WORKFLOW_EXPORT_FORMAT,
      version: WORKFLOW_EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      definition,
      versions,
      dependencies,
    });
  }

  private async resolveDependencies(
    orgId: string,
    versions: readonly WorkflowVersion[],
  ): Promise<WorkflowDependencyRef[]> {
    const candidates = collectDependencyCandidates(versions);
    const dependencies: WorkflowDependencyRef[] = [];
    for (const candidate of candidates) {
      const target = await this.repository.getDefinition(orgId, candidate.workflowId);
      dependencies.push({
        workflowId: candidate.workflowId,
        ...(target === null ? {} : { slug: target.slug, name: target.name }),
        ...(candidate.versionId === undefined ? {} : { versionId: candidate.versionId }),
      });
    }
    return dependencies;
  }
}

function sortVersionsAscending(versions: readonly WorkflowVersion[]): WorkflowVersion[] {
  return [...versions].sort((left, right) => left.versionNumber - right.versionNumber);
}

function collectDependencyCandidates(versions: readonly WorkflowVersion[]): DependencyCandidate[] {
  const byKey = new Map<string, DependencyCandidate>();
  for (const version of versions) {
    collectSpecCandidates(version.spec, byKey);
  }
  return [...byKey.values()].sort((left, right) => {
    const workflowOrder = left.workflowId.localeCompare(right.workflowId);
    if (workflowOrder !== 0) {
      return workflowOrder;
    }
    return (left.versionId ?? '').localeCompare(right.versionId ?? '');
  });
}

function collectSpecCandidates(spec: WorkflowSpec, byKey: Map<string, DependencyCandidate>): void {
  for (const ref of collectWorkflowSubflowRefs(spec)) {
    const key = `${ref.workflowId}:${ref.versionId ?? ''}`;
    if (byKey.has(key)) {
      continue;
    }
    byKey.set(key, {
      workflowId: ref.workflowId,
      ...(ref.versionId === undefined ? {} : { versionId: ref.versionId }),
    });
  }
}
