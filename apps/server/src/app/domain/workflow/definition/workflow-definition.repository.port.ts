import type {
  ActorRef,
  WorkflowCapabilities,
  WorkflowDefinition,
  WorkflowDefinitionStatus,
  WorkflowJsonSchema,
  WorkflowSpec,
  WorkflowVersion,
  WorkflowVersionStatus,
} from '@harnesys/contracts';

export interface WorkflowDefinitionListFilter {
  query?: string;
  tag?: string;
  status?: WorkflowDefinitionStatus;
  includeArchived?: boolean;
}

export interface CreateWorkflowVersionRecord {
  id: string;
  versionNumber: number;
  status: WorkflowVersionStatus;
  spec: WorkflowSpec;
  inputSchema: WorkflowJsonSchema;
  outputSchema: WorkflowJsonSchema;
  capabilities: WorkflowCapabilities;
  contentHash: string;
  changeNote?: string;
  publishedAt: string | null;
  publishedBy?: ActorRef | null;
  createdAt: string;
}

export interface CreateWorkflowDefinitionRecord {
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
  version: CreateWorkflowVersionRecord;
}

export interface UpdateWorkflowDefinitionRecord {
  name?: string;
  description?: string;
  tags?: string[];
  status?: WorkflowDefinitionStatus;
  archivedAt?: string | null;
  updatedAt: string;
}

export interface UpdateDraftWorkflowVersionRecord {
  spec: WorkflowSpec;
  inputSchema: WorkflowJsonSchema;
  outputSchema: WorkflowJsonSchema;
  capabilities: WorkflowCapabilities;
  contentHash: string;
  changeNote?: string;
  updatedAt: string;
}

export interface PublishWorkflowVersionRecord {
  publishedAt: string;
  publishedBy: ActorRef | null;
  updatedAt: string;
  name?: string;
}

export interface ImportWorkflowDefinitionRecord {
  overwriteDefinitionId?: string;
  definition: {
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
  };
  versions: CreateWorkflowVersionRecord[];
}

/**
 * Definition/version aggregate repository.
 *
 * Expected adapter semantics:
 * - listDefinitions/getDefinition/findDefinitionBySlug enrich definitions with
 *   draftVersionId/latestVersionNumber/versionCount and (for get/list) draft+activeVersion.
 * - updateDefinition persists metadata and bumps updatedAt.
 * - updateDraftVersion must reject non-draft versions (published versions are immutable).
 * - publishVersion marks the version published and atomically sets
 *   definition.activeVersionId + definition.status='active' + updatedAt.
 * - importDefinition creates a definition or replaces the definition identified by
 *   overwriteDefinitionId (same id, slug, versions) in one transaction.
 * - SQLite/Postgres adapters map workflow_definitions/workflow_versions tables.
 */
export abstract class WorkflowDefinitionRepositoryPort {
  abstract listDefinitions(
    orgId: string,
    filter: WorkflowDefinitionListFilter,
  ): Promise<WorkflowDefinition[]>;
  abstract getDefinition(orgId: string, workflowId: string): Promise<WorkflowDefinition | null>;
  abstract findDefinitionBySlug(orgId: string, slug: string): Promise<WorkflowDefinition | null>;
  abstract createDefinition(
    orgId: string,
    input: CreateWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition>;
  abstract updateDefinition(
    orgId: string,
    workflowId: string,
    input: UpdateWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition>;
  abstract listVersions(orgId: string, workflowId: string): Promise<WorkflowVersion[]>;
  abstract getVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowVersion | null>;
  abstract getVersionById(orgId: string, versionId: string): Promise<WorkflowVersion | null>;
  abstract createVersion(
    orgId: string,
    workflowId: string,
    input: CreateWorkflowVersionRecord,
  ): Promise<WorkflowVersion>;
  abstract updateDraftVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
    input: UpdateDraftWorkflowVersionRecord,
  ): Promise<WorkflowVersion>;
  abstract publishVersion(
    orgId: string,
    workflowId: string,
    versionId: string,
    input: PublishWorkflowVersionRecord,
  ): Promise<{ definition: WorkflowDefinition; version: WorkflowVersion }>;
  abstract importDefinition(
    orgId: string,
    input: ImportWorkflowDefinitionRecord,
  ): Promise<WorkflowDefinition>;
}
