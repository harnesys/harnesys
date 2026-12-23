import { Inject, Injectable } from '@harnesys/brix';
import {
  type ActorRef,
  type ImportWorkflowBody,
  type WorkflowDefinition,
  type WorkflowDefinitionStatus,
  type WorkflowExportDocument,
  WorkflowExportDocumentSchema,
  type WorkflowImportIdMapping,
  type WorkflowVersion,
} from '@harnesys/contracts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import {
  WorkflowConflict,
  WorkflowValidation,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { CreateWorkflowVersionRecord } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import {
  assertValidWorkflowSlug,
  buildWorkflowVersionContent,
  slugifyWorkflowName,
  type WorkflowVersionContent,
} from '../../../domain/workflow/definition/workflow-definition.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { mapWorkflowSpecAgentIds } from '../../../domain/workflow/definition/workflow-export.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { workflowIssuesFromZod } from '../../../domain/workflow/definition/workflow-validation.ts';
import {
  appendWorkflowAudit,
  assertValidWorkflowSpec,
  eventVersionIdOf,
} from './workflow.helpers.ts';

export interface ImportWorkflowRequest {
  orgId: string;
  principal: UserPrincipal;
  body: ImportWorkflowBody;
}

export interface ImportWorkflowResult {
  definition: WorkflowDefinition;
  idMapping: WorkflowImportIdMapping;
}

@Injectable()
export class ImportWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly actors: WorkflowActorRefPort,
    private readonly audit: OrgAudit,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(request: ImportWorkflowRequest): Promise<ImportWorkflowResult> {
    const document = parseDocument(request.body.document);
    const now = new Date().toISOString();
    const actor = await this.actors.resolveUserActorRef(request.orgId, request.principal.userId);
    const name = request.body.name?.trim() ?? document.definition.name;
    const requestedSlug = resolveImportSlug(request.body, document, name);
    const existing = await this.repository.findDefinitionBySlug(request.orgId, requestedSlug);
    const mapped = await this.mapVersions({
      orgId: request.orgId,
      versions: document.versions,
      agentMapping: request.body.agentMapping,
      actor,
      now,
      name,
      currentWorkflowId: existing?.id,
    });
    if (existing !== null && request.body.overwrite !== true) {
      throw new WorkflowConflict('slug_conflict', {
        slug: requestedSlug,
        workflowId: existing.id,
      });
    }
    const definitionId = existing?.id ?? crypto.randomUUID();
    const createdAt = existing?.createdAt ?? now;
    const activeVersionId = pickActiveVersionId(
      document.definition.activeVersionId,
      mapped.idMap,
      mapped.versions,
    );
    const status = pickDefinitionStatus(document.definition.status, activeVersionId);
    const definition = await this.repository.importDefinition(request.orgId, {
      ...(existing === null ? {} : { overwriteDefinitionId: existing.id }),
      definition: {
        id: definitionId,
        slug: requestedSlug,
        name,
        description: document.definition.description,
        tags: document.definition.tags,
        status,
        activeVersionId,
        createdBy: actor,
        archivedAt: status === 'archived' ? (document.definition.archivedAt ?? now) : null,
        createdAt,
        updatedAt: now,
      },
      versions: mapped.versions,
    });
    await appendWorkflowAudit(this.audit, {
      orgId: request.orgId,
      actorId: request.principal.userId,
      action: 'workflow_imported',
      resource: definition.id,
      at: now,
    });
    const versions = await this.repository.listVersions(request.orgId, definition.id);
    this.events?.emit({
      type: 'definition',
      action: 'imported',
      orgId: request.orgId,
      workflowId: definition.id,
      definition,
      versions,
      ...eventVersionIdOf(definition),
      at: now,
    });
    return {
      definition,
      idMapping: {
        definitionId: { from: document.definition.id, to: definition.id },
        versionIds: Object.fromEntries(mapped.idMap),
      },
    };
  }

  private async mapVersions(input: {
    orgId: string;
    versions: readonly WorkflowVersion[];
    agentMapping: Record<string, string> | undefined;
    actor: ActorRef | null;
    now: string;
    name: string;
    currentWorkflowId?: string;
  }): Promise<{ versions: CreateWorkflowVersionRecord[]; idMap: Map<string, string> }> {
    const { orgId, actor, now, name, currentWorkflowId } = input;
    const sorted = [...input.versions].sort(
      (left, right) => left.versionNumber - right.versionNumber,
    );
    ensureUniqueVersionNumbers(sorted);
    const mapping = input.agentMapping ?? {};
    const records: CreateWorkflowVersionRecord[] = [];
    const idMap = new Map<string, string>();
    for (const version of sorted) {
      const mappedSpec = mapWorkflowSpecAgentIds(version.spec, mapping);
      const syncedSpec = { ...mappedSpec, meta: { ...mappedSpec.meta, name } };
      const parsedSpec = await assertValidWorkflowSpec(this.validator, syncedSpec, {
        orgId,
        repository: this.repository,
        ...(currentWorkflowId === undefined ? {} : { currentWorkflowId }),
      });
      const content = buildWorkflowVersionContent(parsedSpec);
      const id = crypto.randomUUID();
      idMap.set(version.id, id);
      records.push(versionRecord(version, id, content, now, actor));
    }
    return { versions: records, idMap };
  }
}

function resolveImportSlug(
  body: ImportWorkflowBody,
  document: WorkflowExportDocument,
  name: string,
): string {
  if (body.slug !== undefined) {
    return assertValidWorkflowSlug(body.slug);
  }
  if (body.name !== undefined && name !== document.definition.name) {
    return assertValidWorkflowSlug(slugifyWorkflowName(name));
  }
  return document.definition.slug;
}

function parseDocument(document: WorkflowExportDocument) {
  const parsed = WorkflowExportDocumentSchema.safeParse(document);
  if (!parsed.success) {
    throw new WorkflowValidation('export_document_invalid', {
      issues: workflowIssuesFromZod(parsed.error),
    });
  }
  for (const version of parsed.data.versions) {
    if (version.definitionId !== parsed.data.definition.id) {
      throw new WorkflowValidation('version_definition_mismatch', {
        versionId: version.id,
      });
    }
  }
  return parsed.data;
}

function ensureUniqueVersionNumbers(versions: readonly WorkflowVersion[]): void {
  const seen = new Set<number>();
  for (const version of versions) {
    if (seen.has(version.versionNumber)) {
      throw new WorkflowValidation('duplicate_version_number', {
        versionNumber: version.versionNumber,
      });
    }
    seen.add(version.versionNumber);
  }
}

function versionRecord(
  version: WorkflowVersion,
  id: string,
  content: WorkflowVersionContent,
  now: string,
  actor: ActorRef | null,
): CreateWorkflowVersionRecord {
  const published = version.status === 'published';
  return {
    id,
    versionNumber: version.versionNumber,
    status: version.status,
    ...content,
    ...(version.changeNote === undefined ? {} : { changeNote: version.changeNote }),
    publishedAt: published ? (version.publishedAt ?? now) : null,
    publishedBy: published ? (version.publishedBy ?? actor) : null,
    createdAt: version.createdAt.length > 0 ? version.createdAt : now,
  };
}

function pickActiveVersionId(
  originalActiveId: string | null,
  idMap: Map<string, string>,
  versions: readonly CreateWorkflowVersionRecord[],
): string | null {
  if (originalActiveId !== null) {
    const mappedId = idMap.get(originalActiveId);
    if (mappedId !== undefined) {
      const mapped = versions.find(
        (version) => version.id === mappedId && version.status === 'published',
      );
      if (mapped !== undefined) {
        return mapped.id;
      }
    }
  }
  return pickLatestPublishedId(versions);
}

function pickLatestPublishedId(versions: readonly CreateWorkflowVersionRecord[]): string | null {
  const published = versions
    .filter((version) => version.status === 'published')
    .sort((left, right) => right.versionNumber - left.versionNumber);
  return published[0]?.id ?? null;
}

function pickDefinitionStatus(
  original: WorkflowDefinitionStatus,
  activeVersionId: string | null,
): WorkflowDefinitionStatus {
  if (activeVersionId === null) {
    return 'draft';
  }
  return original === 'archived' ? 'archived' : 'active';
}
