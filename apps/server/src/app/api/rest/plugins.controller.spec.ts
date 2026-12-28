import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { InstallPluginBody, PluginMutationResponse } from '@harnesys/contracts';
import type { ApprovePluginServerUseCase } from '../../application/plugins/approve-plugin-server.use-case.ts';
import type { CheckCatalogEntryUseCase } from '../../application/plugins/check-catalog-entry.use-case.ts';
import {
  type InstallPluginRequest,
  InstallPluginUseCase,
} from '../../application/plugins/install-plugin.use-case.ts';
import type { ListPluginsUseCase } from '../../application/plugins/list-plugins.use-case.ts';
import type { RemovePluginUseCase } from '../../application/plugins/remove-plugin.use-case.ts';
import type { SetPluginGrantsUseCase } from '../../application/plugins/set-plugin-grants.use-case.ts';
import type { SetPluginOptionUseCase } from '../../application/plugins/set-plugin-option.use-case.ts';
import {
  type UpdatePluginRequest,
  UpdatePluginUseCase,
} from '../../application/plugins/update-plugin.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { PluginsController } from './plugins.controller.ts';

describe('PluginsController principal forwarding', () => {
  test('install forwards SessionPrincipal to InstallPluginUseCase and propagates 403 for non-host-admin local path', async () => {
    const received: InstallPluginRequest[] = [];
    const installUseCase = Object.assign(
      Object.create(InstallPluginUseCase.prototype) as InstallPluginUseCase,
      {
        execute: async (req: InstallPluginRequest): Promise<PluginMutationResponse> => {
          received.push(req);
          if (req.body.path && !(req.principal?.kind === 'user' && req.principal.isHostAdmin)) {
            throw new ForbiddenException('Host admin role required');
          }
          return {} as PluginMutationResponse;
        },
      },
    );

    const updated: UpdatePluginRequest[] = [];
    const updateUseCase = Object.assign(
      Object.create(UpdatePluginUseCase.prototype) as UpdatePluginUseCase,
      {
        execute: async (req: UpdatePluginRequest): Promise<PluginMutationResponse> => {
          updated.push(req);
          return {} as PluginMutationResponse;
        },
      },
    );

    const controller = new PluginsController(
      {} as ListPluginsUseCase,
      installUseCase,
      updateUseCase,
      {} as SetPluginGrantsUseCase,
      {} as ApprovePluginServerUseCase,
      {} as SetPluginOptionUseCase,
      {} as RemovePluginUseCase,
      {} as CheckCatalogEntryUseCase,
    );

    const nonHostAdmin: UserPrincipal = {
      kind: 'user',
      userId: 'u-1',
      capabilities: ['org.update'],
      orgId: 'org-1',
      isHostAdmin: false,
    };
    const hostAdmin: UserPrincipal = {
      ...nonHostAdmin,
      userId: 'u-admin',
      isHostAdmin: true,
    };

    const body: InstallPluginBody = { path: '/tmp/local-plugin' };
    await expect(controller.install('org-1', body, nonHostAdmin)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await controller.install('org-1', body, hostAdmin);
    expect(received).toHaveLength(2);
    expect(received[0]?.principal).toEqual(nonHostAdmin);
    expect(received[1]?.principal).toEqual(hostAdmin);

    await controller.update('org-1', 'demo', {}, hostAdmin);
    expect(updated).toHaveLength(1);
    expect(updated[0]?.principal).toEqual(hostAdmin);
  });
});
