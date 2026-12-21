import { Injectable } from '@harnesys/brix';
import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import {
  type PublishedWorkflowVersion,
  type ResolvePublishedWorkflowInput,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../domain/workflow/definition/workflow-definition.repository.port.ts';

@Injectable()
export class WorkflowDefinitionLookupAdapter extends WorkflowDefinitionLookupPort {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {
    super();
  }

  async resolvePublished(
    input: ResolvePublishedWorkflowInput,
  ): Promise<PublishedWorkflowVersion | undefined> {
    const definition = await this.repository.getDefinition(input.orgId, input.workflowId);
    if (definition === null) {
      return undefined;
    }
    const version = await this.publishedVersionOf(input.orgId, definition, input.versionNumber);
    if (version === null) {
      return undefined;
    }
    return toPublishedWorkflowVersion(definition, version);
  }

  override async resolvePublishedVersion(input: {
    orgId: string;
    workflowId: string;
    versionId: string;
  }): Promise<PublishedWorkflowVersion | undefined> {
    const definition = await this.repository.getDefinition(input.orgId, input.workflowId);
    if (definition === null) {
      return undefined;
    }
    const version = await this.repository.getVersion(
      input.orgId,
      input.workflowId,
      input.versionId,
    );
    if (version === null || version.status !== 'published') {
      return undefined;
    }
    return toPublishedWorkflowVersion(definition, version);
  }

  override async workflowExists(orgId: string, workflowId: string): Promise<boolean> {
    return (await this.repository.getDefinition(orgId, workflowId)) !== null;
  }

  private async publishedVersionOf(
    orgId: string,
    definition: WorkflowDefinition,
    versionNumber: number | undefined,
  ): Promise<WorkflowVersion | null> {
    if (versionNumber !== undefined) {
      const versions = await this.repository.listVersions(orgId, definition.id);
      const match = versions.find(
        (version) => version.versionNumber === versionNumber && version.status === 'published',
      );
      return match ?? null;
    }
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

function toPublishedWorkflowVersion(
  definition: WorkflowDefinition,
  version: WorkflowVersion,
): PublishedWorkflowVersion {
  return {
    workflowId: definition.id,
    versionId: version.id,
    versionNumber: version.versionNumber,
    slug: definition.slug,
    name: definition.name,
    ...(definition.description.length > 0 ? { description: definition.description } : {}),
    tags: [...definition.tags],
    spec: version.spec,
    inputSchema: version.inputSchema,
    outputSchema: version.outputSchema,
    capabilities: version.capabilities,
    contentHash: version.contentHash,
    publishedAt: version.publishedAt ?? version.createdAt,
  };
}
