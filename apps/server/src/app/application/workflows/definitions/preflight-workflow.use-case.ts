import { Injectable } from '@harnesys/brix';
import {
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
import {
  WorkflowConflict,
  WorkflowValidation,
  WorkflowVersionNotFound,
} from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { collectWorkflowSubflowRefs } from '../../../domain/workflow/definition/workflow-export.ts';
import { buildWorkflowPreflight } from '../../../domain/workflow/definition/workflow-preflight.ts';
import { WorkflowSpecValidatorPort } from '../../../domain/workflow/definition/workflow-spec-validator.port.ts';
import { workflowVaultPreflightWarnings } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import {
  assertValidWorkflowSpec,
  latestVersionOf,
  requireWorkflowDefinition,
} from './workflow.helpers.ts';
import { workflowDecisionPreflightWarnings } from './workflow-decision-preflight.ts';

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
  ) {}

  async execute(request: PreflightWorkflowRequest): Promise<WorkflowPreflightResponse> {
    const target = await this.resolveTarget(request.orgId, request.body);
    const preflight = buildWorkflowPreflight(target.spec, request.body.inputs ?? {});
    const dependencyWarnings = await this.dependencyWarnings(
      request.orgId,
      target.spec,
      target.workflowId,
    );
    const vaultWarnings = await workflowVaultPreflightWarnings(
      request.orgId,
      target.spec,
      this.secrets,
    );
    const decisionWarnings = await workflowDecisionPreflightWarnings({
      orgId: request.orgId,
      spec: target.spec,
      providers: this.providers,
      models: this.models,
      decisionModelId: () => this.memorySettings.decisionModelId(request.orgId),
    });
    const response: WorkflowPreflightResponse = {
      ...preflight,
      ...(target.workflowId === undefined ? {} : { workflowId: target.workflowId }),
      ...(target.versionId === undefined ? {} : { versionId: target.versionId }),
      warnings: [
        ...preflight.warnings,
        ...dependencyWarnings,
        ...vaultWarnings,
        ...decisionWarnings,
      ],
    };
    return WorkflowPreflightResponseSchema.parse(response);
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

  private async dependencyWarnings(
    orgId: string,
    spec: WorkflowSpec,
    currentWorkflowId: string | undefined,
  ): Promise<WorkflowPreflightWarning[]> {
    const warnings: WorkflowPreflightWarning[] = [];
    const seen = new Set<string>();
    for (const ref of collectWorkflowSubflowRefs(spec)) {
      const key = `${ref.workflowId}:${ref.versionId ?? ''}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const target = await this.repository.getDefinition(orgId, ref.workflowId);
      if (target === null) {
        if (ref.workflowId !== currentWorkflowId) {
          warnings.push({
            code: 'subflow_dependency_missing',
            message: `subflow "${ref.nodeId}" references missing workflow ${ref.workflowId}`,
            severity: 'error',
            nodeId: ref.nodeId,
          });
        }
        continue;
      }
      if (ref.versionId !== undefined) {
        const version = await this.repository.getVersion(orgId, target.id, ref.versionId);
        if (version === null) {
          warnings.push({
            code: 'subflow_version_missing',
            message: `subflow "${ref.nodeId}" references missing version ${ref.versionId}`,
            severity: 'error',
            nodeId: ref.nodeId,
          });
        }
      }
    }
    return warnings;
  }
}
