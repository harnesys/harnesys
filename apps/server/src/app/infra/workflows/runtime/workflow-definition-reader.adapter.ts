import { Injectable } from '@harnesys/brix';
import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import type {
  WorkflowResolvedDefinition,
  WorkflowResolvedVersion,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';

/**
 * Resolves workflow versions for runtime runs through the SR-DEF repository.
 * Archived definitions are not startable; any published version remains
 * readable for replay/amendments via `resolveVersion`.
 */
@Injectable()
export class WorkflowDefinitionReaderAdapter extends WorkflowDefinitionReaderPort {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {
    super();
  }

  override async resolvePublishedVersion(
    orgId: string,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    const definition = await this.repository.getDefinition(orgId, workflowId);
    if (
      definition === null ||
      definition.status === 'archived' ||
      (definition.archivedAt ?? null) !== null
    ) {
      return undefined;
    }
    const version =
      versionId === undefined
        ? await this.activeVersionOf(orgId, definition)
        : await this.repository.getVersion(orgId, workflowId, versionId);
    if (version === null || version.status !== 'published') {
      return undefined;
    }
    return toResolvedVersion(definition, version);
  }

  override async resolveVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    const definition = await this.repository.getDefinition(orgId, workflowId);
    if (definition === null) {
      return undefined;
    }
    const version = await this.repository.getVersion(orgId, workflowId, versionId);
    return version === null ? undefined : toResolvedVersion(definition, version);
  }

  override async findDefinition(
    orgId: string,
    workflowId: string,
  ): Promise<WorkflowResolvedDefinition | undefined> {
    const definition = await this.repository.getDefinition(orgId, workflowId);
    if (definition === null) {
      return undefined;
    }
    return {
      id: definition.id,
      name: definition.name,
      activeVersionId: definition.activeVersionId,
      status: definition.status,
    };
  }

  private async activeVersionOf(
    orgId: string,
    definition: WorkflowDefinition,
  ): Promise<WorkflowVersion | null> {
    if (definition.activeVersion?.status === 'published') {
      return definition.activeVersion;
    }
    if (definition.activeVersionId === null) {
      return null;
    }
    const version = await this.repository.getVersion(
      orgId,
      definition.id,
      definition.activeVersionId,
    );
    return version?.status === 'published' ? version : null;
  }
}

function toResolvedVersion(
  definition: WorkflowDefinition,
  version: WorkflowVersion,
): WorkflowResolvedVersion {
  return {
    workflowId: definition.id,
    versionId: version.id,
    versionNumber: version.versionNumber,
    workflowName: definition.name,
    spec: version.spec,
    inputSchema: version.inputSchema,
    outputSchema: version.outputSchema,
  };
}
