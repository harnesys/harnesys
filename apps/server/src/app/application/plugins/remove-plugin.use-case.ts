import { rmSync } from 'node:fs';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginNotFoundException } from '../../domain/plugin/plugin.error.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import {
  assertPathStrictlyInsideRoot,
  assertValidPluginName,
} from '../../infra/plugins/plugin-path-guard.ts';
import { InvalidatePluginsUseCase } from './invalidate-plugins.use-case.ts';

export interface RemovePluginRequest {
  orgId: string;
  name: string;
  deleteData?: boolean;
}

@Injectable()
export class RemovePluginUseCase {
  constructor(
    private readonly plugins: PluginRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly invalidate: InvalidatePluginsUseCase,
  ) {}

  async execute(request: RemovePluginRequest): Promise<void> {
    const name = assertValidPluginName(request.name);
    const current = await this.plugins.findByName(request.orgId, name);
    if (!current) {
      throw new PluginNotFoundException(name);
    }
    const pluginsRoot = this.layout.pluginsDir(request.orgId);
    assertPathStrictlyInsideRoot(current.path, pluginsRoot, 'plugin install path');
    if (request.deleteData === true) {
      const dataRoot = this.layout.pluginsDataDir(request.orgId);
      assertPathStrictlyInsideRoot(current.dataPath, dataRoot, 'plugin data path');
    }
    await this.plugins.delete(request.orgId, name);
    rmSync(current.path, { recursive: true, force: true });
    if (request.deleteData === true) {
      rmSync(current.dataPath, { recursive: true, force: true });
    }
    await this.invalidate.execute({ orgId: request.orgId });
  }
}
