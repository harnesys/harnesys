import type { WorkflowDefinition, WorkflowVersion } from '@harnesys/contracts';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type {
  CreateWorkflowDefinitionRecord,
  CreateWorkflowVersionRecord,
  ImportWorkflowDefinitionRecord,
  PublishWorkflowVersionRecord,
  UpdateDraftWorkflowVersionRecord,
  UpdateWorkflowDefinitionRecord,
  WorkflowDefinitionListFilter,
} from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';

interface StoredDefinition {
  orgId: string;
  definition: WorkflowDefinition;
  versions: Map<string, WorkflowVersion>;
}

function matchesDefinitionListFilter(
  def: WorkflowDefinition,
  filter: WorkflowDefinitionListFilter,
  needle: string | undefined,
): boolean {
  const archived = def.status === 'archived' || (def.archivedAt ?? null) !== null;
  if (!filter.includeArchived && filter.status !== 'archived' && archived) {
    return false;
  }
  if (filter.status !== undefined && def.status !== filter.status) {
    return false;
  }
  if (filter.tag !== undefined && !def.tags.includes(filter.tag)) {
    return false;
  }
  return matchesDefinitionQuery(def, needle);
}

function matchesDefinitionQuery(def: WorkflowDefinition, needle: string | undefined): boolean {
  if (needle === undefined || needle.length === 0) {
    return true;
  }
  const haystack = [def.name, def.description, def.slug, ...def.tags].join(' ').toLowerCase();
  return haystack.includes(needle);
}

/** Test/support repository; production binding uses the SQL adapter after G2. */
export class InMemoryWorkflowDefinitionRepository extends WorkflowDefinitionRepositoryPort {
  private readonly records = new Map<string, StoredDefinition>();

  private key(orgId: string, workflowId: string): string {
    return `${orgId}:${workflowId}`;
  }

  private requireRecord(orgId: string, workflowId: string): StoredDefinition {
    const record = this.records.get(this.key(orgId, workflowId));
    if (record === undefined) {
      throw new WorkflowConflict('workflow_not_found', { workflowId });
    }
    return record;
  }

  private enrich(record: StoredDefinition): WorkflowDefinition {
    const versions = [...record.versions.values()].sort(
      (left, right) => right.versionNumber - left.versionNumber,
    );
    const latest = versions[0] ?? null;
    const draft = versions.find((version) => version.status === 'draft') ?? null;
    const activeId = record.definition.activeVersionId;
    const active = activeId === null ? null : (record.versions.get(activeId) ?? null);
    return structuredClone({
      ...record.definition,
      activeVersionId: active !== null && active.status === 'published' ? active.id : null,
      draftVersionId: draft?.id ?? null,
      latestVersionNumber: latest?.versionNumber ?? null,
      versionCount: record.versions.size,
      activeVersion: active !== null && active.status === 'published' ? active : null,
      draft,
    });
  }

  private assertSlugAvailable(orgId: string, slug: string, excludeWorkflowId?: string): void {
    for (const record of this.records.values()) {
      if (
        record.orgId === orgId &&
        record.definition.slug === slug &&
        record.definition.id !== excludeWorkflowId
      ) {
        throw new WorkflowConflict('slug_conflict', {
          slug,
          workflowId: record.definition.id,
        });
      }
    }
  }

  override async listDefinitions(
    orgId: string,
    filter: WorkflowDefinitionListFilter,
  ): Promise<WorkflowDefinition[]> {
    const needle = filter.query?.trim().toLowerCase();
    return [...this.records.values()]
      .filter((record) => record.orgId === orgId)
      .filter((record) => matchesDefinitionListFilter(record.definition, filter, needle))
      .sort(
        (left, right) =>
          right.definition.updatedAt.localeCompare(left.definition.updatedAt) ||
          right.definition.id.localeCompare(left.definition.id),
      )
      .map((record) => this.enrich(record));
  }

  override async getDefinition(
    orgId: string,
    workflowId: string,
  ): Promise<WorkflowDefinition | null> {
    const record = this.records.get(this.key(orgId, workflowId));
    return record === undefined ? null : this.enrich(record);
  }

  override async findDefinitionBySlug(
    orgId: string,
    slug: string,
  ): Promise<WorkflowDefinition | null> {
    for (const record of this.records.values()) {
      if (record.orgId === orgId && record.definition.slug === slug) {
        return this.enrich(record);
      }
    }
    return null;
  }

  override async createDefinition(
    orgId: string,
    input: CreateWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition> {
    this.assertSlugAvailable(orgId, input.slug);
    if (this.records.has(this.key(orgId, input.id))) {
      throw new WorkflowConflict('workflow_id_conflict', { workflowId: input.id });
    }
    const definition: WorkflowDefinition = {
      id: input.id,
      orgId,
      slug: input.slug,
      name: input.name,
      description: input.description,
      tags: input.tags,
      status: input.status,
      activeVersionId: input.activeVersionId,
      archivedAt: input.archivedAt ?? null,
      ...(input.createdBy === null ? {} : { createdBy: input.createdBy }),
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
    };
    const record: StoredDefinition = {
      orgId,
      definition,
      versions: new Map(),
    };
    record.versions.set(input.version.id, {
      ...input.version,
      definitionId: input.id,
    });
    this.records.set(this.key(orgId, input.id), record);
    return this.enrich(record);
  }

  override async updateDefinition(
    orgId: string,
    workflowId: string,
    input: UpdateWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition> {
    const record = this.requireRecord(orgId, workflowId);
    if (input.name !== undefined) {
      record.definition.name = input.name;
    }
    if (input.description !== undefined) {
      record.definition.description = input.description;
    }
    if (input.tags !== undefined) {
      record.definition.tags = input.tags;
    }
    if (input.status !== undefined) {
      record.definition.status = input.status;
    }
    if (input.archivedAt !== undefined) {
      record.definition.archivedAt = input.archivedAt;
    }
    record.definition.updatedAt = input.updatedAt;
    return this.enrich(record);
  }

  override async listVersions(orgId: string, workflowId: string): Promise<WorkflowVersion[]> {
    const record = this.records.get(this.key(orgId, workflowId));
    if (record === undefined) {
      return [];
    }
    return [...record.versions.values()]
      .sort((left, right) => right.versionNumber - left.versionNumber)
      .map((version) => structuredClone(version));
  }

  override async getVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowVersion | null> {
    const record = this.records.get(this.key(orgId, workflowId));
    const version = record?.versions.get(versionId);
    return version === undefined ? null : structuredClone(version);
  }

  override async getVersionById(orgId: string, versionId: string): Promise<WorkflowVersion | null> {
    for (const record of this.records.values()) {
      if (record.orgId !== orgId) {
        continue;
      }
      const version = record.versions.get(versionId);
      if (version !== undefined) {
        return structuredClone(version);
      }
    }
    return null;
  }

  override async createVersion(
    orgId: string,
    workflowId: string,
    input: CreateWorkflowVersionRecord,
  ): Promise<WorkflowVersion> {
    const record = this.requireRecord(orgId, workflowId);
    for (const existing of record.versions.values()) {
      if (existing.versionNumber === input.versionNumber) {
        throw new WorkflowConflict('version_conflict', {
          workflowId,
          versionNumber: input.versionNumber,
        });
      }
    }
    const version: WorkflowVersion = {
      ...input,
      definitionId: workflowId,
    };
    record.versions.set(version.id, version);
    record.definition.updatedAt = input.createdAt;
    return structuredClone(version);
  }

  override async updateDraftVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
    input: UpdateDraftWorkflowVersionRecord,
  ): Promise<WorkflowVersion> {
    const record = this.requireRecord(orgId, workflowId);
    const version = record.versions.get(versionId);
    if (version === undefined) {
      throw new WorkflowConflict('version_not_found', { workflowId, versionId });
    }
    if (version.status !== 'draft') {
      throw new WorkflowConflict('published_version_immutable', { workflowId, versionId });
    }
    version.spec = input.spec;
    version.inputSchema = input.inputSchema;
    version.outputSchema = input.outputSchema;
    version.capabilities = input.capabilities;
    version.contentHash = input.contentHash;
    if (input.changeNote !== undefined) {
      version.changeNote = input.changeNote;
    }
    record.definition.updatedAt = input.updatedAt;
    return structuredClone(version);
  }

  override async publishVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
    input: PublishWorkflowVersionRecord,
  ): Promise<{ definition: WorkflowDefinition; version: WorkflowVersion }> {
    const record = this.requireRecord(orgId, workflowId);
    const version = record.versions.get(versionId);
    if (version === undefined) {
      throw new WorkflowConflict('version_not_found', { workflowId, versionId });
    }
    if (version.status === 'published') {
      throw new WorkflowConflict('version_already_published', { workflowId, versionId });
    }
    version.status = 'published';
    version.publishedAt = input.publishedAt;
    version.publishedBy = input.publishedBy;
    record.definition.activeVersionId = version.id;
    record.definition.status = 'active';
    if (input.name !== undefined) {
      record.definition.name = input.name;
    }
    record.definition.updatedAt = input.updatedAt;
    return {
      definition: this.enrich(record),
      version: structuredClone(version),
    };
  }

  override async importDefinition(
    orgId: string,
    input: ImportWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition> {
    const overwriteId = input.overwriteDefinitionId;
    if (overwriteId !== undefined) {
      this.requireRecord(orgId, overwriteId);
    }
    this.assertSlugAvailable(orgId, input.definition.slug, overwriteId);
    const newKey = this.key(orgId, input.definition.id);
    if (this.records.has(newKey) && input.definition.id !== overwriteId) {
      throw new WorkflowConflict('workflow_id_conflict', { workflowId: input.definition.id });
    }
    if (overwriteId !== undefined && overwriteId !== input.definition.id) {
      this.records.delete(this.key(orgId, overwriteId));
    }
    const definition: WorkflowDefinition = {
      ...input.definition,
      orgId,
      archivedAt: input.definition.archivedAt ?? null,
      ...(input.definition.createdBy === null ? {} : { createdBy: input.definition.createdBy }),
    };
    const record: StoredDefinition = {
      orgId,
      definition,
      versions: new Map(),
    };
    for (const version of input.versions) {
      record.versions.set(version.id, {
        ...version,
        definitionId: input.definition.id,
      });
    }
    this.records.set(newKey, record);
    return this.enrich(record);
  }
}
