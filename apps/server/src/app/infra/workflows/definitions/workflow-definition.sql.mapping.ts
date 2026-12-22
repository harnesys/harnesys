import type {
  ActorRef,
  WorkflowDefinition,
  WorkflowDefinitionStatus,
  WorkflowTemplate,
  WorkflowVersion,
} from '@harnesys/contracts';
import {
  WorkflowDefinitionSchema,
  WorkflowTemplateSchema,
  WorkflowVersionSchema,
} from '@harnesys/contracts';
import type { Insertable, Selectable, Updateable } from 'kysely';
import type { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { WorkflowValidation } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type {
  CreateWorkflowDefinitionRecord,
  CreateWorkflowVersionRecord,
} from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import type { CreateWorkflowTemplateRecord } from '../../../domain/workflow/definition/workflow-template.repository.port.ts';
import { workflowIssuesFromZod } from '../../../domain/workflow/definition/workflow-validation.ts';
import type {
  WorkflowDefinitionsTable,
  WorkflowTemplatesTable,
  WorkflowVersionsTable,
} from '../../persistence/schema/org-db.ts';

export type DefinitionRow = Selectable<WorkflowDefinitionsTable>;
export type VersionRow = Selectable<WorkflowVersionsTable>;
export type TemplateRow = Selectable<WorkflowTemplatesTable>;

export interface DefinitionViewExtras {
  draftVersionId: string | null;
  latestVersionNumber: number | null;
  versionCount: number;
  activeVersion: WorkflowVersion | null;
  draft: WorkflowVersion | null;
}

export class WorkflowActorRefCache {
  private readonly cache = new Map<string, Promise<ActorRef | null>>();

  constructor(
    private readonly actors: WorkflowActorRefPort,
    private readonly orgId: string,
  ) {}

  resolve(actorId: string | null | undefined): Promise<ActorRef | null> {
    if (actorId === null || actorId === undefined) {
      return Promise.resolve(null);
    }
    const existing = this.cache.get(actorId);
    if (existing !== undefined) {
      return existing;
    }
    const pending = this.actors.resolveActorRefById(this.orgId, actorId);
    this.cache.set(actorId, pending);
    return pending;
  }
}

export function parseJsonColumn(raw: string, field: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new WorkflowValidation('workflow_row_json_invalid', { field });
  }
}

export function parseTagsJson(raw: string): string[] {
  const value = parseJsonColumn(raw, 'tags_json');
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

export function versionFromRow(row: VersionRow, publishedBy: ActorRef | null): WorkflowVersion {
  const parsed = WorkflowVersionSchema.safeParse({
    id: row.id,
    definitionId: row.definition_id,
    versionNumber: row.version_number,
    status: row.status,
    spec: parseJsonColumn(row.spec_json, 'spec_json'),
    inputSchema: parseJsonColumn(row.input_schema_json, 'input_schema_json'),
    outputSchema: parseJsonColumn(row.output_schema_json, 'output_schema_json'),
    capabilities: parseJsonColumn(row.capabilities_json, 'capabilities_json'),
    contentHash: row.content_hash,
    ...(row.change_note === null ? {} : { changeNote: row.change_note }),
    publishedAt: row.published_at,
    publishedBy,
    createdAt: row.created_at,
  });
  if (!parsed.success) {
    throw new WorkflowValidation('workflow_version_row_invalid', {
      versionId: row.id,
      issues: workflowIssuesFromZod(parsed.error),
    });
  }
  return parsed.data;
}

export async function versionViewFromRow(
  row: VersionRow,
  actors: WorkflowActorRefCache,
): Promise<WorkflowVersion> {
  return versionFromRow(row, await actors.resolve(row.published_by));
}

export function definitionFromRow(
  row: DefinitionRow,
  createdBy: ActorRef | null,
  extras: DefinitionViewExtras,
): WorkflowDefinition {
  const parsed = WorkflowDefinitionSchema.safeParse({
    id: row.id,
    orgId: row.org_id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    tags: parseTagsJson(row.tags_json),
    status: row.status,
    activeVersionId: row.active_version_id,
    draftVersionId: extras.draftVersionId,
    latestVersionNumber: extras.latestVersionNumber,
    versionCount: extras.versionCount,
    activeVersion: extras.activeVersion,
    draft: extras.draft,
    createdBy,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
  if (!parsed.success) {
    throw new WorkflowValidation('workflow_definition_row_invalid', {
      workflowId: row.id,
      issues: workflowIssuesFromZod(parsed.error),
    });
  }
  return parsed.data;
}

export function templateFromRow(row: TemplateRow, createdBy: ActorRef | null): WorkflowTemplate {
  const parsed = WorkflowTemplateSchema.safeParse({
    id: row.id,
    source: 'org',
    name: row.name,
    description: row.description,
    tags: parseTagsJson(row.tags_json),
    spec: parseJsonColumn(row.spec_json, 'spec_json'),
    createdBy,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
  if (!parsed.success) {
    throw new WorkflowValidation('workflow_template_row_invalid', {
      templateId: row.id,
      issues: workflowIssuesFromZod(parsed.error),
    });
  }
  return parsed.data;
}

export function definitionInsertValues(
  orgId: string,
  input: CreateWorkflowDefinitionRecord,
): Insertable<WorkflowDefinitionsTable> {
  return {
    id: input.id,
    org_id: orgId,
    slug: input.slug,
    name: input.name,
    description: input.description,
    tags_json: JSON.stringify(input.tags),
    status: input.status,
    active_version_id: input.activeVersionId,
    created_by: input.createdBy?.id ?? null,
    archived_at: input.archivedAt ?? null,
    created_at: input.createdAt,
    updated_at: input.updatedAt,
  };
}

export interface WorkflowDefinitionMetadataValues {
  slug: string;
  name: string;
  description: string;
  tags: string[];
  status: WorkflowDefinitionStatus;
  activeVersionId: string | null;
  createdBy: ActorRef | null;
  archivedAt?: string | null;
  createdAt?: string;
  updatedAt: string;
}

export function importDefinitionInsertValues(
  orgId: string,
  input: {
    id: string;
    slug: string;
    name: string;
    description: string;
    tags: string[];
    status: WorkflowDefinitionStatus;
    activeVersionId: string | null;
    createdBy: ActorRef | null;
    archivedAt?: string | null;
    createdAt: string;
    updatedAt: string;
  },
): Insertable<WorkflowDefinitionsTable> {
  return {
    id: input.id,
    org_id: orgId,
    slug: input.slug,
    name: input.name,
    description: input.description,
    tags_json: JSON.stringify(input.tags),
    status: input.status,
    active_version_id: input.activeVersionId,
    created_by: input.createdBy?.id ?? null,
    archived_at: input.archivedAt ?? null,
    created_at: input.createdAt,
    updated_at: input.updatedAt,
  };
}

export function definitionMetadataValues(
  input: WorkflowDefinitionMetadataValues,
): Updateable<WorkflowDefinitionsTable> {
  return {
    slug: input.slug,
    name: input.name,
    description: input.description,
    tags_json: JSON.stringify(input.tags),
    status: input.status,
    active_version_id: input.activeVersionId,
    created_by: input.createdBy?.id ?? null,
    ...(input.archivedAt === undefined ? {} : { archived_at: input.archivedAt }),
    ...(input.createdAt === undefined ? {} : { created_at: input.createdAt }),
    updated_at: input.updatedAt,
  };
}

export function versionInsertValues(
  orgId: string,
  definitionId: string,
  input: CreateWorkflowVersionRecord,
): Insertable<WorkflowVersionsTable> {
  return {
    id: input.id,
    org_id: orgId,
    definition_id: definitionId,
    version_number: input.versionNumber,
    status: input.status,
    spec_json: JSON.stringify(input.spec),
    input_schema_json: JSON.stringify(input.inputSchema),
    output_schema_json: JSON.stringify(input.outputSchema),
    capabilities_json: JSON.stringify(input.capabilities),
    content_hash: input.contentHash,
    change_note: input.changeNote ?? null,
    published_at: input.publishedAt,
    published_by: input.publishedBy?.id ?? null,
    created_at: input.createdAt,
  };
}

export function templateInsertValues(
  orgId: string,
  input: CreateWorkflowTemplateRecord,
): Insertable<WorkflowTemplatesTable> {
  return {
    id: input.id,
    org_id: orgId,
    name: input.name,
    description: input.description,
    tags_json: JSON.stringify(input.tags),
    spec_json: JSON.stringify(input.spec),
    created_by: input.createdBy?.id ?? null,
    created_at: input.createdAt,
    updated_at: input.updatedAt,
  };
}
