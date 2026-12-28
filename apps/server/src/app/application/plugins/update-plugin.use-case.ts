import { cpSync, existsSync, statSync } from 'node:fs';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { PluginMutationResponse, UpdatePluginBody } from '@harnesys/contracts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginNotFoundException } from '../../domain/plugin/plugin.error.ts';
import type { PluginInstallRecord } from '../../domain/plugin/plugin.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { updatePluginCheckout } from '../../infra/plugins/plugin-git.ts';
import {
  assertNoEscapingSymlinks,
  assertPathStrictlyInsideRoot,
  assertValidPluginName,
} from '../../infra/plugins/plugin-path-guard.ts';
import { InvalidatePluginsUseCase } from './invalidate-plugins.use-case.ts';
import { toListItem } from './plugin-summary.ts';

export interface UpdatePluginRequest {
  orgId: string;
  name: string;
  body: UpdatePluginBody;
  principal?: Principal;
}

@Injectable()
export class UpdatePluginUseCase {
  constructor(
    private readonly plugins: PluginRegistryPort,
    private readonly layout: HostFsLayoutPort,
    private readonly invalidate: InvalidatePluginsUseCase,
  ) {}

  async execute(request: UpdatePluginRequest): Promise<PluginMutationResponse> {
    const name = assertValidPluginName(request.name);
    const current = await this.plugins.findByName(request.orgId, name);
    if (!current) {
      throw new PluginNotFoundException(name);
    }
    const pluginsRoot = this.layout.pluginsDir(request.orgId);
    assertPathStrictlyInsideRoot(current.path, pluginsRoot, 'plugin install path');
    const ref = request.body.ref?.trim();
    const isLocal = isLocalDirectory(current.source);
    if (isLocal) {
      const isHostAdmin =
        request.principal?.kind === 'user' && request.principal.isHostAdmin === true;
      if (!isHostAdmin) {
        throw new ForbiddenException('Host admin role required to refresh a local path plugin');
      }
    }
    const revision = isLocal
      ? await refreshFromLocalPath(current)
      : (
          await updatePluginCheckout({
            path: current.path,
            ...(ref !== undefined && ref.length > 0 ? { ref } : {}),
          })
        ).revision;
    const updated = await this.plugins.upsert({
      ...current,
      revision,
      updatedAt: new Date().toISOString(),
    });
    await this.invalidate.execute({ orgId: request.orgId });
    return toListItem(updated);
  }
}

function isLocalDirectory(source: string): boolean {
  try {
    return existsSync(source) && statSync(source).isDirectory();
  } catch {
    return false;
  }
}

async function refreshFromLocalPath(record: PluginInstallRecord): Promise<string> {
  assertNoEscapingSymlinks(record.source);
  cpSync(record.source, record.path, { recursive: true });
  return 'local';
}
