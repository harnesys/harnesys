import { describe, expect, test } from 'bun:test';
import { getGuardClasses, getRouteTable, isPublic } from '@harnesys/brix';
import { AccountsController } from '../rest/accounts.controller.ts';
import { AddonsPackagesController } from '../rest/addons-packages.controller.ts';
import { AgentHooksController } from '../rest/agent-hooks.controller.ts';
import { AuditController } from '../rest/audit.controller.ts';
import { BrowserController } from '../rest/browser.controller.ts';
import { ContentController } from '../rest/content.controller.ts';
import { ContentGuardController } from '../rest/content-guard.controller.ts';
import { DiscoveryController } from '../rest/discovery.controller.ts';
import { FileRulesController } from '../rest/file-rules.controller.ts';
import { FleetController } from '../rest/fleet.controller.ts';
import { FleetNodesController } from '../rest/fleet-nodes.controller.ts';
import { HostFsController } from '../rest/host-fs.controller.ts';
import { KnowledgeController } from '../rest/knowledge.controller.ts';
import { LspController } from '../rest/lsp.controller.ts';
import { McpController } from '../rest/mcp.controller.ts';
import { MemoryController, MemoryStatusController } from '../rest/memory.controller.ts';
import { OrgBackupController } from '../rest/org-backup.controller.ts';
import { OrgsController } from '../rest/orgs.controller.ts';
import { PermissionRulesController } from '../rest/permission-rules.controller.ts';
import { PlacementQueueController } from '../rest/placement-queue.controller.ts';
import {
  PluginCatalogController,
  PluginRegistriesController,
} from '../rest/plugin-registries.controller.ts';
import { PluginsController } from '../rest/plugins.controller.ts';
import { PresetsController } from '../rest/presets.controller.ts';
import { PromptsController } from '../rest/prompts.controller.ts';
import { ProvidersController } from '../rest/providers.controller.ts';
import { SkillsController } from '../rest/skills.controller.ts';
import { OrgTerminalsController, TerminalsController } from '../rest/terminals.controller.ts';
import { ToolchainController } from '../rest/toolchain.controller.ts';
import { UsageController } from '../rest/usage.controller.ts';
import { VaultController } from '../rest/vault.controller.ts';
import { AddonHostAdminGuard } from './addon-host-admin.guard.ts';
import { DeskReadGuard, DeskWriteGuard } from './desk-access.guard.ts';
import { HostAdminGuard } from './host-admin.guard.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import {
  AgentManageGuard,
  FleetInviteGuard,
  FleetManageGuard,
  FleetReadGuard,
  HostPromoteGuard,
  SourceReadGuard,
  SourceWriteGuard,
  TerminalOpenGuard,
  TerminalReadGuard,
} from './org-capability.guard.ts';
import { OrgUpdateGuard } from './org-update.guard.ts';

type ControllerClass = new (...args: never[]) => unknown;

function guards(controller: ControllerClass, method: string): string[] {
  return getGuardClasses(controller, method).map((guard) => guard.name);
}

describe('controller guard audit', () => {
  test('org configuration and content controllers carry membership and capability guards', () => {
    const expectations: Array<[ControllerClass, string, string[]]> = [
      [VaultController, 'list', [OrgAccessGuard.name]],
      [ProvidersController, 'list', [OrgAccessGuard.name]],
      [ProvidersController, 'create', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [PromptsController, 'list', [OrgAccessGuard.name, DeskReadGuard.name]],
      [PromptsController, 'create', [AgentManageGuard.name]],
      [McpController, 'upsert', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [PluginsController, 'install', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [BrowserController, 'orgSettings', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [UsageController, 'setPrice', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ToolchainController, 'install', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [
        SkillsController,
        'install',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
      [KnowledgeController, 'upsertRootHandler', [SourceWriteGuard.name]],
      [MemoryController, 'putPin', [DeskWriteGuard.name]],
      [MemoryStatusController, 'settings', [DeskWriteGuard.name]],
      [
        AgentHooksController,
        'test',
        [OrgAccessGuard.name, DeskReadGuard.name, DeskWriteGuard.name, AgentManageGuard.name],
      ],
      [AuditController, 'list', [OrgAccessGuard.name]],
      [AccountsController, 'list', [OrgAccessGuard.name]],
      [PermissionRulesController, 'list', [OrgAccessGuard.name]],
      [FileRulesController, 'list', [OrgAccessGuard.name]],
      [ContentGuardController, 'list', [OrgAccessGuard.name]],
      [
        ContentController,
        'write',
        [OrgAccessGuard.name, SourceReadGuard.name, SourceWriteGuard.name],
      ],
      [LspController, 'orgPut', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [
        TerminalsController,
        'create',
        [OrgAccessGuard.name, TerminalReadGuard.name, TerminalOpenGuard.name],
      ],
      [
        OrgTerminalsController,
        'create',
        [OrgAccessGuard.name, TerminalReadGuard.name, TerminalOpenGuard.name],
      ],
    ];
    for (const [controller, method, required] of expectations) {
      const present = guards(controller, method);
      for (const guard of required) {
        expect(present).toContain(guard);
      }
    }
  });

  test('fleet endpoints split read, manage, invite, and promote capabilities', () => {
    expect(guards(FleetController, 'nodes')).toContain(FleetReadGuard.name);
    expect(guards(FleetController, 'createProfile')).toContain(FleetManageGuard.name);
    expect(guards(FleetController, 'createInvite')).toContain(FleetInviteGuard.name);
    expect(guards(FleetController, 'startPromote')).toContain(HostPromoteGuard.name);
    expect(guards(FleetNodesController, 'remove')).toContain(FleetManageGuard.name);
    expect(guards(PlacementQueueController, 'profileQueue')).toContain(FleetReadGuard.name);
  });

  test('POST /fleet/proxy/:nodeId is not registered on FleetController', () => {
    const routes = getRouteTable(FleetController);
    expect(
      routes.some((route) => route.method === 'POST' && route.path === '/fleet/proxy/:nodeId'),
    ).toBe(false);
    expect(routes.some((route) => route.path.includes('/proxy'))).toBe(false);
    expect('proxy' in FleetController.prototype).toBe(false);
  });

  test('host-admin endpoints require HostAdminGuard or AddonHostAdminGuard and discovery pair is not public', () => {
    const hostAdminRoutes: Array<[ControllerClass, string]> = [
      [OrgsController, 'create'],
      [OrgBackupController, 'restore'],
      [HostFsController, 'browse'],
      [HostFsController, 'createDir'],
      [PluginRegistriesController, 'add'],
      [PluginRegistriesController, 'refresh'],
      [PluginRegistriesController, 'remove'],
      [PresetsController, 'save'],
      [PresetsController, 'replace'],
      [PresetsController, 'remove'],
      [PresetsController, 'importFile'],
      [DiscoveryController, 'retargetOrg'],
      [DiscoveryController, 'acceptPromote'],
    ];
    for (const [controller, method] of hostAdminRoutes) {
      expect(guards(controller, method)).toContain(HostAdminGuard.name);
    }

    for (const method of [
      'list',
      'rescan',
      'plan',
      'upload',
      'confirm',
      'remove',
      'prune',
      'readPolicy',
      'writePolicy',
    ]) {
      expect(guards(AddonsPackagesController, method)).toContain(AddonHostAdminGuard.name);
    }

    expect(isPublic(DiscoveryController, 'pair')).toBe(false);

    // Read-only registry and preset endpoints stay readable for authenticated users.
    expect(guards(PluginRegistriesController, 'list')).not.toContain(HostAdminGuard.name);
    expect(guards(PluginCatalogController, 'catalog')).not.toContain(HostAdminGuard.name);
    expect(guards(PresetsController, 'list')).not.toContain(HostAdminGuard.name);
    expect(guards(PresetsController, 'get')).not.toContain(HostAdminGuard.name);
    expect(guards(PresetsController, 'download')).not.toContain(HostAdminGuard.name);
  });
});
