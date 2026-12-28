import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { InstallPluginBody, PluginMutationResponse } from '@harnesys/contracts';
import { loadPluginIrFromDirectory } from 'harnesys/adapters/node';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PluginConflictException } from '../../domain/plugin/plugin.error.ts';
import type { PluginInstallRecord } from '../../domain/plugin/plugin.ts';
import { PluginRegistriesPort } from '../../domain/plugin/plugin-registries.port.ts';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { stageInstallSource } from '../../infra/plugins/install-sources.ts';
import {
  assertNoEscapingSymlinks,
  assertPathStrictlyInsideRoot,
  assertValidPluginName,
  PLUGIN_NAME_RE,
} from '../../infra/plugins/plugin-path-guard.ts';
import { InvalidatePluginsUseCase } from './invalidate-plugins.use-case.ts';
import { toPluginSummary } from './plugin-summary.ts';

export interface InstallPluginRequest {
  orgId: string;
  body: InstallPluginBody;
  principal?: Principal;
  /** Internal test-only opt-in to allow cloning local git repositories. */
  allowLocalGit?: boolean;
}

@Injectable()
export class InstallPluginUseCase {
  constructor(
    private readonly plugins: PluginRegistryPort,
    private readonly registries: PluginRegistriesPort,
    private readonly layout: HostFsLayoutPort,
    private readonly invalidate: InvalidatePluginsUseCase,
  ) {}

  async execute(request: InstallPluginRequest): Promise<PluginMutationResponse> {
    const isHostAdmin =
      request.principal?.kind === 'user' && request.principal.isHostAdmin === true;
    const requestedPath = request.body.path?.trim();
    if (requestedPath !== undefined && requestedPath.length > 0 && !isHostAdmin) {
      throw new ForbiddenException('Host admin role required for local path plugin installation');
    }
    const staged = await stageInstallSource(
      request.body,
      this.registries,
      this.layout,
      request.orgId,
      {
        allowLocalPath: isHostAdmin,
        allowLocalGit: request.allowLocalGit,
      },
    );
    try {
      return await this.finalize(request.orgId, request.body, staged);
    } finally {
      await staged.cleanup?.();
    }
  }

  private async finalize(
    orgId: string,
    body: InstallPluginBody,
    staged: Awaited<ReturnType<typeof stageInstallSource>>,
  ): Promise<PluginMutationResponse> {
    const requestedName = body.pluginName?.trim();
    if (requestedName !== undefined && requestedName.length > 0) {
      assertValidPluginName(requestedName);
    }
    const stagedName = requestedName || basename(staged.dir);
    const pluginsRoot = this.layout.ensurePluginsDir(orgId);
    const dataRoot = this.layout.pluginsDataDir(orgId);
    mkdirSync(dataRoot, { recursive: true });

    const copyRoot = staged.checkoutRoot ?? staged.dir;
    assertNoEscapingSymlinks(copyRoot);

    const safeInitialDataPath =
      PLUGIN_NAME_RE.test(stagedName) && !stagedName.includes('..')
        ? join(dataRoot, stagedName)
        : staged.dir;
    const loaded = await loadPluginIrFromDirectory({
      root: staged.dir,
      pluginData: safeInitialDataPath,
    });
    const name = assertValidPluginName(
      (requestedName || loaded.ir.identity.name || stagedName).trim(),
    );
    if (await this.plugins.findByName(orgId, name)) {
      throw new PluginConflictException(`plugin ${name} already exists`);
    }
    const dest = join(pluginsRoot, name);
    const dataPath = join(dataRoot, name);
    assertPathStrictlyInsideRoot(dest, pluginsRoot, 'plugin install path');
    assertPathStrictlyInsideRoot(dataPath, dataRoot, 'plugin data path');
    if (existsSync(dest)) {
      throw new PluginConflictException(`plugin path already exists: ${dest}`);
    }
    cpSync(copyRoot, dest, { recursive: true });
    const pluginPath =
      staged.checkoutRoot === undefined
        ? dest
        : join(dest, relative(staged.checkoutRoot, staged.dir));
    assertPathStrictlyInsideRoot(pluginPath, pluginsRoot, 'plugin path');
    mkdirSync(dataPath, { recursive: true });

    const now = new Date().toISOString();
    const record: PluginInstallRecord = {
      orgId,
      name,
      source: staged.source,
      revision: staged.revision,
      path: pluginPath,
      dataPath,
      format: loaded.ir.sourceFormat,
      grants: {},
      options: {},
      ...(staged.registryId !== undefined ? { registryId: staged.registryId } : {}),
      ...(staged.catalogPluginName !== undefined
        ? { catalogPluginName: staged.catalogPluginName }
        : {}),
      installedAt: now,
      updatedAt: now,
    };
    try {
      await this.plugins.upsert(record);
    } catch (err) {
      rmSync(dest, { recursive: true, force: true });
      throw err;
    }
    await this.invalidate.execute({ orgId });
    const finalLoaded = await loadPluginIrFromDirectory({
      root: pluginPath,
      pluginData: dataPath,
    });
    return {
      plugin: toPluginSummary(record, finalLoaded.ir),
      diagnostics: finalLoaded.diagnostics,
    };
  }
}
