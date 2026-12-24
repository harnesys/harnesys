import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import { EvalVariantAgentMaterializer } from '../../application/eval/eval-variant-agent.materializer.ts';
import { EvalRunnerUnavailable } from '../../domain/eval/eval.error.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import { EvalVariantNotFound } from '../../domain/eval/eval-lab.error.ts';
import { EvalVariantRepositoryPort } from '../../domain/eval/eval-lab-repository.port.ts';
import type {
  EvalCancelReason,
  EvalExternalRunnerInfo,
  EvalRunLink,
  EvalRunnerHandle,
  EvalRunnerModelList,
  EvalRunnerStartRequest,
} from '../../domain/eval/eval-runner.port.ts';
import { EvalRunnerPort } from '../../domain/eval/eval-runner.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { wrapMaterializedAgentHandle } from './eval-materialized-agent-handle.ts';
import {
  type ExternalCliDriver,
  type ExternalCliHandle,
  ExternalCliModelListError,
} from './external-cli-driver.ts';
import { resolveExternalCliEnvironment } from './external-cli-environment.ts';
import { EXTERNAL_CLI_REGISTRY, ExternalCliRegistry } from './external-cli-registry.ts';
import { HarnessAgentRunner } from './harness-agent-runner.ts';
import {
  createEvalPane,
  type EvalPane,
  removeEvalPane,
  sanitizeCliErrorText,
} from './isolated-cli-home.ts';

@Injectable()
export class EvalRunnerRouter extends EvalRunnerPort {
  private readonly logger: Logger;

  constructor(
    @Inject(EXTERNAL_CLI_REGISTRY) private readonly registry: ExternalCliRegistry,
    private readonly agentRunner: HarnessAgentRunner,
    private readonly variants: EvalVariantRepositoryPort,
    private readonly materializer: EvalVariantAgentMaterializer,
    private readonly layout: HostFsLayoutPort,
    private readonly toolchain: ToolchainPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('eval-runner-router');
  }

  async listExternalRunners(orgId: string): Promise<EvalExternalRunnerInfo[]> {
    return await Promise.all(
      this.registry.list().map((driver) => this.describeDriver(orgId, driver)),
    );
  }

  override async listExternalRunnerModels(
    orgId: string,
    runnerId: string,
  ): Promise<EvalRunnerModelList> {
    const driver = this.registry.get(runnerId);
    if (driver === undefined) {
      throw new EvalRunnerUnavailable('runner_unavailable', { runnerId });
    }
    if (driver.listModels === undefined) {
      throw new EvalRunnerUnavailable('models_unavailable', { runnerId });
    }
    const environment = resolveExternalCliEnvironment(this.toolchain, orgId, driver.id);
    const probe = await driver.probe(environment);
    if (!probe.available) {
      throw new EvalRunnerUnavailable(probe.unavailableReason ?? 'runner_unavailable', {
        runnerId,
      });
    }
    const pane = await this.createPane(`models-${driver.id}-${randomUUID()}`, driver.id);
    try {
      return await driver.listModels(
        { paneDir: pane.paneDir, paneHome: pane.paneHome },
        environment,
      );
    } catch (error) {
      this.logger.warn(
        { runnerId: driver.id, error: sanitizeCliErrorText(errorText(error)) },
        'eval runner models list failed',
      );
      if (error instanceof ExternalCliModelListError) {
        throw new EvalRunnerUnavailable(error.reason, { runnerId: driver.id });
      }
      throw new EvalRunnerUnavailable('runner_models_failed', { runnerId: driver.id });
    } finally {
      await this.removePaneBestEffort(pane.paneDir);
    }
  }

  async start(request: EvalRunnerStartRequest): Promise<EvalRunnerHandle> {
    if (request.target.kind === 'agent') {
      if (request.memory === 'ephemeral') {
        return await this.startEphemeralAgent(request, request.target.agentId);
      }
      return await this.agentRunner.start(request);
    }
    // Variant targets already materialize a fresh ephemeral agent per run;
    // external runners keep their own isolated pane and do not use living-agent
    // memory, so the ephemeral policy is already satisfied / a no-op for them.
    if (request.target.kind === 'variant') {
      return await this.startVariant(request, request.target.variantId);
    }
    return await this.startExternal(request, request.target.runnerId);
  }

  private async startEphemeralAgent(
    request: EvalRunnerStartRequest,
    sourceAgentId: string,
  ): Promise<EvalRunnerHandle> {
    const trialId = request.trialId ?? request.runId;
    const materialized = await this.materializer.materializeEphemeralAgent({
      orgId: request.orgId,
      sourceAgentId,
      trialId,
    });
    const agentRequest: EvalRunnerStartRequest = {
      ...request,
      target: { kind: 'agent', agentId: materialized.agentId },
      trialId,
    };
    let handle: EvalRunnerHandle;
    try {
      handle = await this.agentRunner.start(agentRequest);
    } catch (error) {
      await this.cleanupVariantAgent(request.orgId, materialized.agentId);
      throw error;
    }
    return wrapMaterializedAgentHandle(request.orgId, materialized.agentId, handle, (orgId, id) =>
      this.cleanupVariantAgent(orgId, id),
    );
  }

  private async startVariant(
    request: EvalRunnerStartRequest,
    variantId: string,
  ): Promise<EvalRunnerHandle> {
    const variant = await this.variants.get(request.orgId, variantId);
    if (variant === null) {
      throw new EvalVariantNotFound(variantId);
    }
    const trialId = request.trialId ?? request.runId;
    const materialized = await this.materializer.materialize({
      orgId: request.orgId,
      variantId: variant.id,
      variantHash: variant.hash,
      snapshot: variant.snapshot,
      label: request.label,
      trialId,
    });
    const agentRequest: EvalRunnerStartRequest = {
      ...request,
      target: { kind: 'agent', agentId: materialized.agentId },
      variantSnapshot: variant.snapshot,
      variantId: variant.id,
      trialId,
    };
    let handle: EvalRunnerHandle;
    try {
      handle = await this.agentRunner.start(agentRequest);
    } catch (error) {
      await this.cleanupVariantAgent(request.orgId, materialized.agentId);
      throw error;
    }
    return wrapMaterializedAgentHandle(request.orgId, materialized.agentId, handle, (orgId, id) =>
      this.cleanupVariantAgent(orgId, id),
    );
  }

  private async cleanupVariantAgent(orgId: string, agentId: string): Promise<void> {
    try {
      await this.materializer.cleanup(orgId, agentId);
    } catch (error) {
      this.logger.warn(
        { orgId, agentId, error: sanitizeCliErrorText(errorText(error)) },
        'eval variant agent cleanup failed',
      );
    }
  }

  private async describeDriver(
    orgId: string,
    driver: ExternalCliDriver,
  ): Promise<EvalExternalRunnerInfo> {
    try {
      const environment = resolveExternalCliEnvironment(this.toolchain, orgId, driver.id);
      const result = await driver.probe(environment);
      const versionInfo = {
        ...(result.minimumVersion === undefined ? {} : { minimumVersion: result.minimumVersion }),
        ...(result.installedVersion === undefined
          ? {}
          : { installedVersion: result.installedVersion }),
      };
      if (result.available) {
        return { id: driver.id, label: driver.label, available: true, ...versionInfo };
      }
      return {
        id: driver.id,
        label: driver.label,
        available: false,
        unavailableReason: result.unavailableReason ?? 'binary_missing',
        ...versionInfo,
      };
    } catch (error) {
      this.logger.warn(
        { runnerId: driver.id, error: sanitizeCliErrorText(errorText(error)) },
        'eval runner probe failed',
      );
      return {
        id: driver.id,
        label: driver.label,
        available: false,
        unavailableReason: 'binary_missing',
      };
    }
  }

  private async startExternal(
    request: EvalRunnerStartRequest,
    runnerId: string,
  ): Promise<EvalRunnerHandle> {
    const driver = this.registry.get(runnerId);
    if (driver === undefined) {
      throw new EvalRunnerUnavailable('runner_unavailable', { runnerId });
    }
    const pane = await this.createPane(request.runId, driver.id);
    let handle: ExternalCliHandle;
    try {
      const environment = resolveExternalCliEnvironment(this.toolchain, request.orgId, driver.id);
      handle = driver.start(
        {
          runId: request.runId,
          prompt: request.prompt,
          paneDir: pane.paneDir,
          paneHome: pane.paneHome,
          ...(request.workspaceDir === undefined ? {} : { workspaceDir: request.workspaceDir }),
          ...(request.model === undefined ? {} : { model: request.model }),
          ...(request.effort === undefined ? {} : { effort: request.effort }),
          ...(request.variant === undefined ? {} : { variant: request.variant }),
        },
        environment,
      );
    } catch (error) {
      await this.removePaneBestEffort(pane.paneDir);
      this.logger.warn(
        {
          runnerId: driver.id,
          runId: request.runId,
          error: sanitizeCliErrorText(errorText(error)),
        },
        'eval external runner start failed',
      );
      throw new EvalRunnerUnavailable('runner_spawn_failed', { runnerId: driver.id });
    }
    return this.wrapExternalHandle(pane, handle);
  }

  private async createPane(runId: string, runnerId: string): Promise<EvalPane> {
    try {
      return await createEvalPane(this.layout.home(), runId);
    } catch (error) {
      this.logger.warn(
        { runnerId, runId, error: sanitizeCliErrorText(errorText(error)) },
        'eval pane creation failed',
      );
      throw new EvalRunnerUnavailable('runner_spawn_failed', { runnerId });
    }
  }

  private wrapExternalHandle(pane: EvalPane, handle: ExternalCliHandle): EvalRunnerHandle {
    let removal: Promise<void> | null = null;
    const removePane = (): Promise<void> => {
      if (removal === null) {
        removal = this.removePaneBestEffort(pane.paneDir);
      }
      return removal;
    };
    const events = this.wrapExternalEvents(handle, removePane);
    return {
      events,
      linkage: (async function* (): AsyncGenerator<EvalRunLink | null> {})(),
      cancel: async (reason: EvalCancelReason): Promise<void> => {
        try {
          await handle.cancel(reason);
        } finally {
          await handle.exit.catch(() => undefined);
          await removePane();
        }
      },
    };
  }

  private async *wrapExternalEvents(
    handle: ExternalCliHandle,
    removePane: () => Promise<void>,
  ): AsyncGenerator<EvalStreamEvent> {
    let completed = false;
    try {
      for await (const event of handle.events) {
        yield event;
      }
      completed = true;
    } finally {
      if (!completed) {
        try {
          await handle.cancel('shutdown');
        } catch {}
      }
      await handle.exit.catch(() => undefined);
      await removePane();
    }
  }

  private async removePaneBestEffort(paneDir: string): Promise<void> {
    try {
      await removeEvalPane(paneDir);
    } catch (error) {
      this.logger.warn(
        { error: sanitizeCliErrorText(errorText(error)) },
        'eval pane removal failed',
      );
    }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
