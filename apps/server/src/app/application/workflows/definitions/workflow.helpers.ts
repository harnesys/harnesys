import type {
  WorkflowDefinition,
  WorkflowSpec,
  WorkflowValidationIssue,
  WorkflowVersion,
  WorkflowVersionStatus,
} from '@harnesys/contracts';
import type { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import type { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowValidation,
  WorkflowVersionNotFound,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import {
  assertValidWorkflowSlug,
  buildWorkflowVersionContent,
  resolveUniqueWorkflowSlug,
  slugifyWorkflowName,
} from '../../../domain/workflow/definition/workflow-definition.ts';
import type {
  WorkflowSpecValidationResult,
  WorkflowSpecValidatorPort,
} from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import {
  normalizeWorkflowSpec,
  withWorkflowIssueActions,
} from '../../../domain/workflow/definition/workflow-validation.ts';
import {
  type WorkflowSubflowLinkValidationOptions,
  workflowSubflowLinkIssues,
} from './workflow-subflow-links.ts';

export function eventVersionIdOf(definition: WorkflowDefinition): { versionId?: string } {
  const versionId =
    definition.draft?.id ??
    definition.draftVersionId ??
    definition.activeVersion?.id ??
    definition.activeVersionId ??
    undefined;
  return versionId === undefined || versionId === null ? {} : { versionId };
}

export interface WorkflowDraftServices {
  repository: WorkflowDefinitionRepositoryPort;
  validator: WorkflowSpecValidatorPort;
  actors: WorkflowActorRefPort;
}

export interface CreateWorkflowDraftInput {
  orgId: string;
  principal: UserPrincipal;
  name: string;
  slug?: string | undefined;
  description?: string | undefined;
  tags?: string[] | undefined;
  spec: unknown;
}

export function latestVersionOf(versions: readonly WorkflowVersion[]): WorkflowVersion | null {
  let latest: WorkflowVersion | null = null;
  for (const version of versions) {
    if (latest === null || version.versionNumber > latest.versionNumber) {
      latest = version;
    }
  }
  return latest;
}

export function draftVersionOf(versions: readonly WorkflowVersion[]): WorkflowVersion | null {
  let draft: WorkflowVersion | null = null;
  for (const version of versions) {
    if (version.status !== 'draft') {
      continue;
    }
    if (draft === null || version.versionNumber > draft.versionNumber) {
      draft = version;
    }
  }
  return draft;
}

export function findVersionByStatus(
  versions: readonly WorkflowVersion[],
  status: WorkflowVersionStatus,
): WorkflowVersion | null {
  return versions.find((version) => version.status === status) ?? null;
}

export async function requireWorkflowDefinition(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  workflowId: string,
): Promise<WorkflowDefinition> {
  const definition = await repository.getDefinition(orgId, workflowId);
  if (definition === null) {
    throw new WorkflowNotFound(workflowId);
  }
  return definition;
}

export async function requireWorkflowVersion(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  workflowId: string,
  versionId: string,
): Promise<WorkflowVersion> {
  const version = await repository.getVersion(orgId, workflowId, versionId);
  if (version === null) {
    throw new WorkflowVersionNotFound(versionId);
  }
  return version;
}

export interface WorkflowSpecOrgValidationScope extends WorkflowSubflowLinkValidationOptions {
  orgId: string;
  repository: WorkflowDefinitionRepositoryPort;
}

export async function validateWorkflowSpecInOrg(
  validator: WorkflowSpecValidatorPort,
  spec: unknown,
  scope: WorkflowSpecOrgValidationScope,
): Promise<WorkflowSpecValidationResult> {
  const result = await validator.validate(spec);
  let issues = result.issues;
  if (result.valid && !issues.some((issue) => issue.severity !== 'warning')) {
    try {
      const normalized = normalizeWorkflowSpec(spec);
      const linkIssues = await workflowSubflowLinkIssues(
        scope.repository,
        scope.orgId,
        normalized,
        scope.currentWorkflowId === undefined ? {} : { currentWorkflowId: scope.currentWorkflowId },
      );
      issues = [...issues, ...linkIssues];
    } catch (error) {
      if (!(error instanceof WorkflowValidation)) {
        throw error;
      }
      const details = error.details as { issues?: WorkflowValidationIssue[] } | undefined;
      if (Array.isArray(details?.issues)) {
        issues = [...issues, ...details.issues];
      }
    }
  }
  const withActions = withWorkflowIssueActions(issues);
  return {
    valid: !withActions.some((issue) => issue.severity !== 'warning'),
    issues: withActions,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Override only `spec.meta.name` while preserving the rest of the spec and meta fields.
 * Invalid spec/meta shapes are left untouched so schema validation still rejects them.
 */
export function withWorkflowSpecName(spec: unknown, name: string): unknown {
  if (!isRecord(spec) || !isRecord(spec.meta)) {
    return spec;
  }
  return { ...spec, meta: { ...spec.meta, name } };
}

export async function assertValidWorkflowSpec(
  validator: WorkflowSpecValidatorPort,
  spec: unknown,
  scope?: WorkflowSpecOrgValidationScope,
): Promise<WorkflowSpec> {
  const result =
    scope === undefined
      ? await validator.validate(spec)
      : await validateWorkflowSpecInOrg(validator, spec, scope);
  const issues = withWorkflowIssueActions(result.issues);
  const hasErrors = issues.some((issue) => issue.severity !== 'warning');
  if (!result.valid || hasErrors) {
    throw new WorkflowValidation('spec_invalid', { issues });
  }
  try {
    return normalizeWorkflowSpec(spec);
  } catch (error) {
    if (error instanceof WorkflowValidation) {
      throw error;
    }
    throw new WorkflowValidation('spec_invalid', { cause: String(error) });
  }
}

export async function resolveSlugForNewDefinition(
  repository: WorkflowDefinitionRepositoryPort,
  orgId: string,
  requestedSlug: string | undefined,
  name: string,
): Promise<string> {
  if (requestedSlug !== undefined) {
    const slug = assertValidWorkflowSlug(requestedSlug);
    const existing = await repository.findDefinitionBySlug(orgId, slug);
    if (existing !== null) {
      throw new WorkflowConflict('slug_conflict', { slug, workflowId: existing.id });
    }
    return slug;
  }
  const base = slugifyWorkflowName(name);
  return resolveUniqueWorkflowSlug(base, async (slug) => {
    return (await repository.findDefinitionBySlug(orgId, slug)) !== null;
  });
}

export async function createWorkflowDraft(
  services: WorkflowDraftServices,
  input: CreateWorkflowDraftInput,
): Promise<WorkflowDefinition> {
  const name = input.name.trim();
  const spec = await assertValidWorkflowSpec(
    services.validator,
    withWorkflowSpecName(input.spec, name),
    {
      orgId: input.orgId,
      repository: services.repository,
    },
  );
  const content = buildWorkflowVersionContent(spec);
  const slug = await resolveSlugForNewDefinition(
    services.repository,
    input.orgId,
    input.slug,
    name,
  );
  const actor = await services.actors.resolveUserActorRef(input.orgId, input.principal.userId);
  const now = new Date().toISOString();
  const workflowId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  return await services.repository.createDefinition(input.orgId, {
    id: workflowId,
    slug,
    name,
    description: input.description ?? '',
    tags: input.tags ?? [],
    status: 'draft',
    activeVersionId: null,
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
    version: {
      id: versionId,
      versionNumber: 1,
      status: 'draft',
      ...content,
      publishedAt: null,
      publishedBy: null,
      createdAt: now,
    },
  });
}

export interface WorkflowAuditInput {
  orgId: string;
  actorId: string;
  action: string;
  resource: string;
  result?: string;
  at?: string;
}

export async function appendWorkflowAudit(
  audit: OrgAudit,
  input: WorkflowAuditInput,
): Promise<void> {
  await audit.append(input.orgId, {
    id: crypto.randomUUID(),
    at: input.at ?? new Date().toISOString(),
    actorKind: 'user',
    actorId: input.actorId,
    viaNodeId: null,
    action: input.action,
    resource: input.resource,
    result: input.result ?? 'ok',
  });
}
