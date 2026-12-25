import { Injectable } from '@harnesys/brix';
import {
  type WorkflowDefinition,
  type WorkflowPreflightBody,
  type WorkflowPreflightResponse,
  WorkflowPreflightResponseSchema,
  type WorkflowPreflightWarning,
  type WorkflowSpec,
  type WorkflowVersion,
} from '@harnesys/contracts';
import { OrgMemorySettingsPort } from '../../../domain/agent/agent-memory.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import {
  WorkflowConflict,
  WorkflowValidation,
  WorkflowVersionNotFound,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { workflowVaultPreflightWarnings } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import {
  assertValidWorkflowSpec,
  latestVersionOf,
  requireWorkflowDefinition,
} from './workflow.helpers.ts';
import { workflowDecisionPreflightWarnings } from './workflow-decision-preflight.ts';
import { workflowLlmPreflightWarnings } from './workflow-llm-preflight.ts';
import {
  dedupeWorkflowPreflightWarnings,
  expandWorkflowPreflight,
  type WorkflowSubflowResolution,
} from './workflow-preflight-expansion.ts';

export interface PreflightWorkflowRequest {
  orgId: string;
  body: WorkflowPreflightBody;
}

interface PreflightTarget {
  spec: WorkflowSpec;
  workflowId?: string;
  versionId?: string;
}

@Injectable()
export class PreflightWorkflowUseCase {
  constructor(
    private readonly repository: WorkflowDefinitionRepositoryPort,
    private readonly validator: WorkflowSpecValidatorPort,
    private readonly secrets: SecretStorePort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly memorySettings: OrgMemorySettingsPort,
    private readonly orgSettings?: OrgSettingsPort,
  ) {}

  async execute(request: PreflightWorkflowRequest): Promise<WorkflowPreflightResponse> {
    const target = await this.resolveTarget(request.orgId, request.body);
    const expansion = await expandWorkflowPreflight({
      spec: target.spec,
      inputs: request.body.inputs ?? {},
      ...(target.workflowId === undefined ? {} : { currentWorkflowId: target.workflowId }),
      ...(target.workflowId === undefined
        ? {}
        : {
            rootWorkflow: {
              workflowId: target.workflowId,
              ...(target.versionId === undefined ? {} : { versionId: target.versionId }),
            },
          }),
      resolveSubflow: (workflowId, versionId) =>
        this.resolveSubflow(request.orgId, workflowId, versionId),
    });
    const preflight = expansion.preflight;
    const vaultWarnings: WorkflowPreflightWarning[] = [];
    const decisionWarnings: WorkflowPreflightWarning[] = [];
    const llmWarnings: WorkflowPreflightWarning[] = [];
    for (const spec of expansion.expandedSpecs) {
      vaultWarnings.push(
        ...(await workflowVaultPreflightWarnings(request.orgId, spec, this.secrets)),
      );
      decisionWarnings.push(
        ...(await workflowDecisionPreflightWarnings({
          orgId: request.orgId,
          spec,
          providers: this.providers,
          models: this.models,
          decisionModelId: () => this.memorySettings.decisionModelId(request.orgId),
        })),
      );
      llmWarnings.push(
        ...(await workflowLlmPreflightWarnings({
          orgId: request.orgId,
          spec,
          providers: this.providers,
          models: this.models,
          ...(this.orgSettings === undefined
            ? {}
            : {
                defaultModelId: async () =>
                  (
                    await this.orgSettings?.load(request.orgId)
                  )?.defaultModelId,
              }),
        })),
      );
    }
    const response: WorkflowPreflightResponse = {
      ...preflight,
      ...(target.workflowId === undefined ? {} : { workflowId: target.workflowId }),
      ...(target.versionId === undefined ? {} : { versionId: target.versionId }),
      warnings: dedupeWorkflowPreflightWarnings([
        ...preflight.warnings,
        ...vaultWarnings,
        ...decisionWarnings,
        ...llmWarnings,
      ]),
    };
    return WorkflowPreflightResponseSchema.parse(response);
  }

  private async resolveSubflow(
    orgId: string,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowSubflowResolution> {
    const definition = await this.repository.getDefinition(orgId, workflowId);
    if (
      definition === null ||
      definition.status === 'archived' ||
      (definition.archivedAt ?? null) !== null
    ) {
      return { ok: false, missing: versionId === undefined ? 'workflow' : 'version' };
    }
    const version =
      versionId === undefined
        ? await this.activePublishedVersion(orgId, definition)
        : await this.repository.getVersion(orgId, definition.id, versionId);
    if (version === null || version.status !== 'published') {
      return { ok: false, missing: versionId === undefined ? 'workflow' : 'version' };
    }
    return { ok: true, spec: version.spec };
  }

  private async activePublishedVersion(
    orgId: string,
    definition: WorkflowDefinition,
  ): Promise<WorkflowVersion | null> {
    if (definition.activeVersion !== undefined) {
      return definition.activeVersion !== null && definition.activeVersion.status === 'published'
        ? definition.activeVersion
        : null;
    }
    if (definition.activeVersionId === null) {
      return null;
    }
    const version = await this.repository.getVersion(
      orgId,
      definition.id,
      definition.activeVersionId,
    );
    return version !== null && version.status === 'published' ? version : null;
  }

  private async resolveTarget(
    orgId: string,
    body: WorkflowPreflightBody,
  ): Promise<PreflightTarget> {
    if (body.spec !== undefined) {
      const spec = await assertValidWorkflowSpec(this.validator, body.spec);
      return {
        spec,
        ...(body.workflowId === undefined ? {} : { workflowId: body.workflowId }),
        ...(body.versionId === undefined ? {} : { versionId: body.versionId }),
      };
    }
    if (body.versionId !== undefined) {
      return await this.resolveByVersionId(orgId, body.versionId, body.workflowId);
    }
    if (body.workflowId === undefined) {
      throw new WorkflowValidation('preflight_target_required', {});
    }
    return await this.resolveByWorkflowId(orgId, body.workflowId);
  }

  private async resolveByVersionId(
    orgId: string,
    versionId: string,
    workflowId: string | undefined,
  ): Promise<PreflightTarget> {
    const version = await this.repository.getVersionById(orgId, versionId);
    if (version === null || (workflowId !== undefined && version.definitionId !== workflowId)) {
      throw new WorkflowVersionNotFound(versionId);
    }
    const definition = await requireWorkflowDefinition(
      this.repository,
      orgId,
      version.definitionId,
    );
    const spec = await assertValidWorkflowSpec(this.validator, version.spec);
    return {
      spec,
      workflowId: workflowId ?? definition.id,
      versionId: version.id,
    };
  }

  private async resolveByWorkflowId(orgId: string, workflowId: string): Promise<PreflightTarget> {
    const definition = await requireWorkflowDefinition(this.repository, orgId, workflowId);
    const version = await this.pickVersion(orgId, definition.id, definition.activeVersionId);
    if (version === null) {
      throw new WorkflowConflict('workflow_has_no_versions', { workflowId });
    }
    const spec = await assertValidWorkflowSpec(this.validator, version.spec);
    return { spec, workflowId, versionId: version.id };
  }

  private async pickVersion(
    orgId: string,
    workflowId: string,
    activeVersionId: string | null,
  ): Promise<WorkflowVersion | null> {
    if (activeVersionId !== null) {
      const active = await this.repository.getVersion(orgId, workflowId, activeVersionId);
      if (active !== null) {
        return active;
      }
    }
    const versions = await this.repository.listVersions(orgId, workflowId);
    return latestVersionOf(versions);
  }
}
