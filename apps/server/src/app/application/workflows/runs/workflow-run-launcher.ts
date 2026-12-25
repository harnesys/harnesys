import { Inject, Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  WorkflowBudget,
  WorkflowPreflightResponse,
  WorkflowPreflightWarning,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
  WorkflowSpec,
} from '@harnesys/contracts';
import { compileWorkflow, validateWorkflowInputs, WorkflowValidationError } from 'harnesys';
import { OrgMemorySettingsPort } from '../../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { workflowVaultPreflightWarnings } from '../../../domain/workflow/definition/workflow-vault-refs.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import {
  WorkflowDefinitionReaderPort,
  type WorkflowResolvedVersion,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import {
  WorkflowRunConfirmationRequiredException,
  WorkflowRunConflictException,
  WorkflowRunPolicyDeniedException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import {
  type WorkflowRuntimeSettings,
  WorkflowRuntimeSettingsPort,
} from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import { workflowDecisionPreflightWarnings } from '../definitions/workflow-decision-preflight.ts';
import { workflowLlmPreflightWarnings } from '../definitions/workflow-llm-preflight.ts';
import {
  dedupeWorkflowPreflightWarnings,
  expandWorkflowPreflight,
  type WorkflowSubflowResolution,
} from '../definitions/workflow-preflight-expansion.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';
import { workflowReferencePreflightWarnings } from './workflow-reference-preflight.ts';
import { buildQueuedRunRecord } from './workflow-run-launcher.record.ts';

export interface LaunchWorkflowRunInput {
  orgId: string;
  workflowId: string;
  versionId?: string;
  inputs: Record<string, unknown>;
  origin: WorkflowRunOrigin;
  originRef?: WorkflowRunOriginRef;
  idempotencyKey?: string;
  budget?: WorkflowBudget;
  initiator: ActorRef | null;
  parentRunId?: string;
  parentStepPath?: string;
  /** Explicit user confirmation for preflight-confirmed runs (contract `confirm`). */
  confirm?: boolean;
}

@Injectable()
export class WorkflowRunLauncher {
  constructor(
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly settings: WorkflowRuntimeSettingsPort,
    private readonly clock: WorkflowClockPort,
    private readonly secrets: SecretStorePort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly memorySettings: OrgMemorySettingsPort,
    private readonly orgSettings?: OrgSettingsPort,
    @Inject(SourceRegistryPort) private readonly sources?: SourceRegistryPort,
    @Inject(AgentRegistryPort) private readonly agents?: AgentRegistryPort,
  ) {}

  async launch(input: LaunchWorkflowRunInput): Promise<WorkflowRunRecord> {
    const existing = await this.findByIdempotencyKey(input);
    if (existing !== undefined) {
      this.assertIdempotencyMatch(input, existing);
      return existing;
    }
    const runtimeSettings = await this.loadRuntimeSettings(input);
    const resolved = await this.resolvePublishedOrThrow(input);
    const spec = this.compileSpecOrThrow(resolved.spec);
    this.assertInputsValid(spec, input.inputs);
    const { preflight, warnings } = await this.evaluatePreflight({
      orgId: input.orgId,
      workflowId: input.workflowId,
      resolvedVersionId: resolved.versionId,
      inputs: input.inputs,
      spec,
      agentConcurrencyDefault: runtimeSettings.workflowAgentConcurrency,
    });
    this.assertPreflightAllowsRun(input, preflight, warnings);
    const record = buildQueuedRunRecord({ launch: input, resolved, spec, clock: this.clock });
    const inserted = await this.insertRun(input, record);
    if (inserted.created) {
      await this.afterRunInserted(inserted.record, input.orgId);
    }
    return inserted.record;
  }

  private async findByIdempotencyKey(
    input: LaunchWorkflowRunInput,
  ): Promise<WorkflowRunRecord | undefined> {
    if (input.idempotencyKey === undefined) {
      return undefined;
    }
    return await this.runs.findByIdempotencyKey(input.orgId, input.idempotencyKey);
  }

  private assertIdempotencyMatch(input: LaunchWorkflowRunInput, existing: WorkflowRunRecord): void {
    const sameDefinition = existing.definitionId === input.workflowId;
    const sameVersion = input.versionId === undefined || existing.versionId === input.versionId;
    if (sameDefinition && sameVersion) {
      return;
    }
    throw new WorkflowRunConflictException(
      `idempotency key "${input.idempotencyKey ?? existing.idempotencyKey ?? ''}" is already used by workflow ${existing.definitionId} (run ${existing.id})`,
      {
        code: 'idempotency_conflict',
        reason: 'idempotency_conflict',
        idempotencyKey: input.idempotencyKey,
        workflowId: input.workflowId,
        ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
        existingRunId: existing.id,
        existingWorkflowId: existing.definitionId,
        existingVersionId: existing.versionId,
      },
    );
  }

  private async loadRuntimeSettings(
    input: LaunchWorkflowRunInput,
  ): Promise<WorkflowRuntimeSettings> {
    const runtimeSettings = await this.settings.load(input.orgId);
    if (!runtimeSettings.workflowsEnabled) {
      throw new WorkflowRunPolicyDeniedException(
        `workflows are disabled for organization ${input.orgId}`,
        {
          code: 'policy_denied',
          setting: 'workflowsEnabled',
          workflowId: input.workflowId,
        },
      );
    }
    return runtimeSettings;
  }

  private async resolvePublishedOrThrow(
    input: LaunchWorkflowRunInput,
  ): Promise<WorkflowResolvedVersion> {
    const resolved = await this.definitions.resolvePublishedVersion(
      input.orgId,
      input.workflowId,
      input.versionId,
    );
    if (resolved !== undefined) {
      return resolved;
    }
    const definition = await this.definitions.findDefinition(input.orgId, input.workflowId);
    if (definition === undefined) {
      throw new WorkflowRunValidationException(`workflow not found: ${input.workflowId}`, {
        code: 'workflow_not_found',
        workflowId: input.workflowId,
      });
    }
    throw new WorkflowRunValidationException(
      input.versionId === undefined
        ? `workflow ${input.workflowId} has no published version to run`
        : `workflow ${input.workflowId} version ${input.versionId} was not found or is not published`,
      {
        code: 'version_not_published',
        workflowId: input.workflowId,
        ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
      },
    );
  }

  private compileSpecOrThrow(spec: WorkflowSpec): WorkflowSpec {
    try {
      return compileWorkflow(spec, { validate: true }).spec;
    } catch (error) {
      if (error instanceof WorkflowValidationError) {
        throw new WorkflowRunValidationException(
          `workflow definition is invalid: ${error.message}`,
          { code: 'workflow_validation_failed', issues: error.issues },
        );
      }
      throw error;
    }
  }

  private assertInputsValid(spec: WorkflowSpec, inputs: Record<string, unknown>): void {
    const validation = validateWorkflowInputs(spec, inputs);
    if (validation.ok) {
      return;
    }
    throw new WorkflowRunValidationException(
      `workflow inputs do not match inputSchema: ${validation.errors
        .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
        .join('; ')}`,
      { code: 'validation_error', errors: validation.errors },
    );
  }

  private assertPreflightAllowsRun(
    input: LaunchWorkflowRunInput,
    preflight: WorkflowPreflightResponse,
    warnings: WorkflowPreflightWarning[],
  ): void {
    const blocking = warnings.filter((warning) => warning.severity === 'error');
    if (blocking.length > 0) {
      throw new WorkflowRunValidationException(
        `workflow preflight failed: ${blocking.map((warning) => warning.message).join('; ')}`,
        { code: 'validation_error', warnings: blocking },
      );
    }
    if (preflight.confirmationRequired && input.confirm !== true) {
      throw new WorkflowRunConfirmationRequiredException(
        `workflow ${input.workflowId} requires explicit confirmation before starting a run`,
        {
          code: 'confirmation_required',
          workflowId: input.workflowId,
          confirmationRequired: true,
          steps: preflight.steps,
          agentCalls: preflight.agentCalls,
          scripts: preflight.scripts,
          warnings,
        },
      );
    }
  }

  private async insertRun(
    input: LaunchWorkflowRunInput,
    record: WorkflowRunRecord,
  ): Promise<{ record: WorkflowRunRecord; created: boolean }> {
    try {
      return { record: await this.runs.insert(record), created: true };
    } catch (error) {
      if (input.idempotencyKey !== undefined && error instanceof WorkflowRunConflictException) {
        const existing = await this.runs.findByIdempotencyKey(input.orgId, input.idempotencyKey);
        if (existing !== undefined) {
          this.assertIdempotencyMatch(input, existing);
          return { record: existing, created: false };
        }
      }
      throw error;
    }
  }

  private async afterRunInserted(inserted: WorkflowRunRecord, orgId: string): Promise<void> {
    await this.events.record(
      inserted.id,
      'run.queued',
      {
        workflowId: inserted.definitionId,
        versionId: inserted.versionId,
        origin: inserted.origin,
      },
      orgId,
    );
    this.events.emitRun(inserted, 'created');
    this.kicker.kick(orgId, inserted.id);
  }

  private async evaluatePreflight(input: {
    orgId: string;
    workflowId: string;
    resolvedVersionId: string;
    inputs: Record<string, unknown>;
    spec: WorkflowSpec;
    agentConcurrencyDefault: number;
  }): Promise<{ preflight: WorkflowPreflightResponse; warnings: WorkflowPreflightWarning[] }> {
    const expansion = await expandWorkflowPreflight({
      spec: input.spec,
      inputs: input.inputs,
      limits: { agentConcurrencyDefault: input.agentConcurrencyDefault },
      currentWorkflowId: input.workflowId,
      rootWorkflow: { workflowId: input.workflowId, versionId: input.resolvedVersionId },
      resolveSubflow: (workflowId, versionId) =>
        this.resolveSubflow(input.orgId, workflowId, versionId),
    });
    const vaultWarnings: WorkflowPreflightWarning[] = [];
    const decisionWarnings: WorkflowPreflightWarning[] = [];
    const llmWarnings: WorkflowPreflightWarning[] = [];
    for (const expandedSpec of expansion.expandedSpecs) {
      vaultWarnings.push(
        ...(await workflowVaultPreflightWarnings(input.orgId, expandedSpec, this.secrets)),
      );
      decisionWarnings.push(
        ...(await workflowDecisionPreflightWarnings({
          orgId: input.orgId,
          spec: expandedSpec,
          providers: this.providers,
          models: this.models,
          decisionModelId: () => this.memorySettings.decisionModelId(input.orgId),
        })),
      );
      llmWarnings.push(
        ...(await workflowLlmPreflightWarnings({
          orgId: input.orgId,
          spec: expandedSpec,
          providers: this.providers,
          models: this.models,
          ...(this.orgSettings === undefined ? {} : { settings: this.orgSettings }),
        })),
      );
    }
    const referenceWarnings = await workflowReferencePreflightWarnings({
      orgId: input.orgId,
      specs: expansion.expandedSpecs,
      ...(this.sources === undefined ? {} : { sources: this.sources }),
      ...(this.agents === undefined ? {} : { agents: this.agents }),
    });
    return {
      preflight: expansion.preflight,
      warnings: dedupeWorkflowPreflightWarnings([
        ...vaultWarnings,
        ...decisionWarnings,
        ...llmWarnings,
        ...expansion.preflight.warnings,
        ...referenceWarnings,
      ]),
    };
  }

  private async resolveSubflow(
    orgId: string,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowSubflowResolution> {
    const child = await this.definitions.resolvePublishedVersion(orgId, workflowId, versionId);
    if (child === undefined) {
      return { ok: false, missing: versionId === undefined ? 'workflow' : 'version' };
    }
    return { ok: true, spec: child.spec };
  }
}
