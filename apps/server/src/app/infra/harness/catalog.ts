import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HttpException, Injectable, NotFoundException } from '@harnesys/brix';
import type {
  HarnessModelInfo as ContractHarnessModelInfo,
  HarnessDriverInfo,
  HarnessDriverModelsResponse,
  HarnessDriversResponse,
} from '@harnesys/contracts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { listCodexModels } from '../eval/drivers/codex-runtime.ts';
import { listOpencodeModels } from '../eval/drivers/opencode-runtime.ts';
import { ExternalCliModelListError } from '../eval/external-cli-driver.ts';
import { resolveExternalCliEnvironment } from '../eval/external-cli-environment.ts';
import { driverDescriptorFor } from './catalog-descriptors.ts';
import type { HarnessDriver, HarnessModelInfo, HarnessProbeResult } from './driver.ts';
import { HarnessRegistry } from './registry.ts';

export const HARNESS_MODEL_CACHE_TTL_MS = 60_000;

function mapEvalModelInfo(model: {
  id: string;
  label: string;
  provider?: string;
  providerLabel?: string;
  model?: string;
  efforts?: string[];
  variants?: string[];
  default?: boolean;
}): ContractHarnessModelInfo {
  return {
    id: model.id,
    label: model.label,
    ...(model.provider === undefined ? {} : { provider: model.provider }),
    ...(model.providerLabel === undefined ? {} : { providerLabel: model.providerLabel }),
    ...(model.model === undefined ? {} : { model: model.model }),
    ...(model.efforts === undefined || model.efforts.length === 0
      ? {}
      : { efforts: [...model.efforts] }),
    ...(model.variants === undefined || model.variants.length === 0
      ? {}
      : { variants: [...model.variants] }),
    ...(model.default === true ? { default: true } : {}),
  };
}

function mapDriverModelInfo(model: HarnessModelInfo): ContractHarnessModelInfo {
  return {
    id: model.id,
    label: model.label,
    ...(model.provider === undefined ? {} : { provider: model.provider }),
    ...(model.providerLabel === undefined ? {} : { providerLabel: model.providerLabel }),
    ...(model.model === undefined ? {} : { model: model.model }),
    ...(model.efforts === undefined || model.efforts.length === 0
      ? {}
      : { efforts: [...model.efforts] }),
    ...(model.defaultEffort === undefined ? {} : { defaultEffort: model.defaultEffort }),
    ...(model.variants === undefined || model.variants.length === 0
      ? {}
      : { variants: [...model.variants] }),
    ...(model.default === true ? { default: true } : {}),
  };
}

function defaultModelIdOf(models: readonly ContractHarnessModelInfo[]): string | undefined {
  return models.find((model) => model.default === true)?.id;
}

function failureReason(error: unknown): string {
  if (error instanceof ExternalCliModelListError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

@Injectable()
export class HarnessCatalogService {
  private readonly cache = new Map<
    string,
    { expiresAt: number; value: HarnessDriverModelsResponse }
  >();

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly toolchain: ToolchainPort,
    private readonly registry: HarnessRegistry,
  ) {}

  async listDrivers(orgId: string): Promise<HarnessDriversResponse> {
    return {
      drivers: await Promise.all(
        this.registry.list().map((driver) => this.driverInfo(orgId, driver)),
      ),
    };
  }

  private async driverInfo(orgId: string, driver: HarnessDriver): Promise<HarnessDriverInfo> {
    const environment = resolveExternalCliEnvironment(this.toolchain, orgId, driver.id);
    let probe: HarnessProbeResult;
    try {
      probe = await driver.probe(environment);
    } catch {
      probe = { available: false, unavailableReason: 'failed' };
    }
    const descriptor = driverDescriptorFor(driver);
    return {
      id: driver.id,
      label: driver.label,
      available: probe.available,
      ...(probe.unavailableReason === undefined
        ? {}
        : { unavailableReason: probe.unavailableReason }),
      ...(probe.minimumVersion === undefined ? {} : { minimumVersion: probe.minimumVersion }),
      ...(probe.installedVersion === undefined ? {} : { installedVersion: probe.installedVersion }),
      supportsEffort: descriptor.supportsEffort,
      ...(descriptor.modes === undefined ? {} : { modes: descriptor.modes }),
      options: descriptor.options,
      modelsSupported: descriptor.modelsSupported,
      ...(descriptor.modelsUnavailableReason === undefined
        ? {}
        : { modelsUnavailableReason: descriptor.modelsUnavailableReason }),
      ...(descriptor.hint === undefined ? {} : { hint: descriptor.hint }),
      ...(descriptor.builtinToolControl === undefined
        ? {}
        : { builtinToolControl: descriptor.builtinToolControl }),
      ...(descriptor.builtinTools === undefined ? {} : { builtinTools: descriptor.builtinTools }),
      ...(descriptor.builtinToolNote === undefined
        ? {}
        : { builtinToolNote: descriptor.builtinToolNote }),
    };
  }

  async listModels(
    orgId: string,
    driverId: string,
    refresh = false,
  ): Promise<HarnessDriverModelsResponse> {
    const driver = this.registry.get(driverId);
    if (driver === undefined) {
      throw new NotFoundException(`harness driver "${driverId}" is not registered`);
    }
    const key = `${orgId}:${driverId}`;
    if (!refresh) {
      const cached = this.cache.get(key);
      if (cached !== undefined && cached.expiresAt > Date.now()) {
        return cached.value;
      }
    }
    const value = await this.loadModels(orgId, driverId, driver);
    if (value.supported) {
      this.cache.set(key, { expiresAt: Date.now() + HARNESS_MODEL_CACHE_TTL_MS, value });
    } else {
      this.cache.delete(key);
    }
    return value;
  }

  private async loadModels(
    orgId: string,
    driverId: string,
    driver: HarnessDriver,
  ): Promise<HarnessDriverModelsResponse> {
    if (driverId === 'opencode') {
      return this.loadExternalModels(orgId, driverId, 'opencode', driver);
    }
    if (driverId === 'codex') {
      return this.loadExternalModels(orgId, driverId, 'codex', driver);
    }
    const descriptor = driverDescriptorFor(driver);
    if (!descriptor.modelsSupported || driver.listModels === undefined) {
      return {
        driverId,
        supported: false,
        models: [],
        reason:
          descriptor.modelsUnavailableReason ??
          `${driver.label} does not expose a model catalog; enter a model id manually.`,
      };
    }
    const environment = resolveExternalCliEnvironment(this.toolchain, orgId, driverId);
    try {
      const models = await driver.listModels(environment);
      const mapped = models.map(mapDriverModelInfo);
      const defaultModelId = defaultModelIdOf(mapped);
      return {
        driverId,
        supported: true,
        models: mapped,
        ...(defaultModelId === undefined ? {} : { defaultModelId }),
      };
    } catch (error) {
      return {
        driverId,
        supported: false,
        models: [],
        reason: `Could not list models for ${driver.label}: ${failureReason(error)}`,
      };
    }
  }

  private async loadExternalModels(
    orgId: string,
    driverId: 'opencode' | 'codex',
    command: string,
    driver: HarnessDriver,
  ): Promise<HarnessDriverModelsResponse> {
    const environment = resolveExternalCliEnvironment(this.toolchain, orgId, command);
    const root = join(this.layout.orgDir(orgId), 'harness', 'catalog', driverId);
    const paneDir = root;
    const paneHome = join(root, 'home');
    try {
      mkdirSync(paneDir, { recursive: true, mode: 0o700 });
      mkdirSync(paneHome, { recursive: true, mode: 0o700 });
      const result =
        driverId === 'opencode'
          ? await listOpencodeModels({ paneDir, paneHome }, environment)
          : await listCodexModels({ paneDir, paneHome }, environment);
      const mapped = result.models.map(mapEvalModelInfo);
      const defaultModelId = defaultModelIdOf(mapped);
      return {
        driverId,
        supported: result.supported,
        models: mapped,
        ...(defaultModelId === undefined ? {} : { defaultModelId }),
        ...(result.reason === undefined ? {} : { reason: result.reason }),
      };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      return {
        driverId,
        supported: false,
        models: [],
        reason: `Could not list models for ${driver.label}: ${failureReason(error)}`,
      };
    }
  }
}
