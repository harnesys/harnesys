import { Injectable } from '@harnesys/brix';
import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { WorkflowDefinitionRepositoryPort } from '../../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import {
  WorkflowDefinitionReaderPort,
  type WorkflowResolvedDefinition,
  type WorkflowResolvedVersion,
} from '../../../../domain/workflow/run/workflow-definition-reader.port.ts';

function resolvedVersionOf(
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

/**
 * SR-RUN `WorkflowDefinitionReaderPort` backed by the SR-DEF definition
 * repository. Archived definitions are not startable; any published version
 * remains readable for replay/amendments via `resolveVersion`.
 */
@Injectable()
export class WorkflowDefinitionReaderAdapter extends WorkflowDefinitionReaderPort {
  constructor(private readonly definitions: WorkflowDefinitionRepositoryPort) {
    super();
  }

  override async resolvePublishedVersion(
    orgId: string,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    const definition = await this.definitions.getDefinition(orgId, workflowId);
    if (
      definition === null ||
      definition.status === 'archived' ||
      (definition.archivedAt ?? null) !== null
    ) {
      return undefined;
    }
    const version =
      versionId === undefined
        ? await this.activePublishedVersion(orgId, definition)
        : await this.publishedVersion(orgId, workflowId, versionId);
    return version === null ? undefined : resolvedVersionOf(definition, version);
  }

  override async resolveVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    const definition = await this.definitions.getDefinition(orgId, workflowId);
    if (definition === null) {
      return undefined;
    }
    const version = await this.definitions.getVersion(orgId, workflowId, versionId);
    return version === null ? undefined : resolvedVersionOf(definition, version);
  }

  override async findDefinition(
    orgId: string,
    workflowId: string,
  ): Promise<WorkflowResolvedDefinition | undefined> {
    const definition = await this.definitions.getDefinition(orgId, workflowId);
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

  private async activePublishedVersion(
    orgId: string,
    definition: WorkflowDefinition,
  ): Promise<WorkflowVersion | null> {
    if (definition.activeVersionId === null) {
      return null;
    }
    if (
      definition.activeVersion !== undefined &&
      definition.activeVersion !== null &&
      definition.activeVersion.status === 'published'
    ) {
      return definition.activeVersion;
    }
    return await this.publishedVersion(orgId, definition.id, definition.activeVersionId);
  }

  private async publishedVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowVersion | null> {
    const version = await this.definitions.getVersion(orgId, workflowId, versionId);
    return version !== null && version.status === 'published' ? version : null;
  }
}
