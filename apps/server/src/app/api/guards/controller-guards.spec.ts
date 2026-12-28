import { describe, expect, test } from 'bun:test';
import { getGuardClasses, getRouteTable, isPublic } from '@harnesys/brix';
import { AccountsController } from '../rest/accounts.controller.ts';
import { AddonsPackagesController } from '../rest/addons-packages.controller.ts';
import { AgentHooksController } from '../rest/agent-hooks.controller.ts';
import { AppsController } from '../rest/apps.controller.ts';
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
import { ModePresetsController } from '../rest/mode-presets.controller.ts';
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
import { PreviewController } from '../rest/preview.controller.ts';
import { PromptsController } from '../rest/prompts.controller.ts';
import { ProvidersController } from '../rest/providers.controller.ts';
import { SkillsController } from '../rest/skills.controller.ts';
import { OrgTerminalsController, TerminalsController } from '../rest/terminals.controller.ts';
import { ToolchainController } from '../rest/toolchain.controller.ts';
import { UsageController } from '../rest/usage.controller.ts';
import { VaultController } from '../rest/vault.controller.ts';
import { AddonHostAdminGuard } from './addon-host-admin.guard.ts';
import {
  auditOrgMembershipGuards,
  auditOrgMutatingGuards,
} from './controller-guards.audit-baseline.ts';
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
  test('org configuration, policy, preview, and content controllers carry membership and capability guards on every mutating handler', () => {
    const expectations: Array<[ControllerClass, string, string[]]> = [
      [VaultController, 'list', [OrgAccessGuard.name]],
      [ProvidersController, 'list', [OrgAccessGuard.name]],
      [ProvidersController, 'create', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [PromptsController, 'list', [OrgAccessGuard.name, DeskReadGuard.name]],
      [
        PromptsController,
        'create',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
      [
        PromptsController,
        'update',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
      [
        PromptsController,
        'delete',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
      [ModePresetsController, 'list', [OrgAccessGuard.name, DeskReadGuard.name]],
      [
        ModePresetsController,
        'create',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
      [
        ModePresetsController,
        'update',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
      [
        ModePresetsController,
        'remove',
        [OrgAccessGuard.name, DeskReadGuard.name, AgentManageGuard.name],
      ],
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
      // ContentGuardController: GET readable with OrgAccessGuard; all mutations require OrgUpdateGuard.
      [ContentGuardController, 'get', [OrgAccessGuard.name]],
      [ContentGuardController, 'list', [OrgAccessGuard.name]],
      [ContentGuardController, 'releases', [OrgAccessGuard.name]],
      [ContentGuardController, 'put', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ContentGuardController, 'scan', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ContentGuardController, 'trust', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ContentGuardController, 'clear', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ContentGuardController, 'release', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ContentGuardController, 'revoke', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [ContentGuardController, 'revokeReleaseByHash', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      // PermissionRulesController: GET readable; create/remove require OrgUpdateGuard.
      [PermissionRulesController, 'list', [OrgAccessGuard.name]],
      [PermissionRulesController, 'create', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [PermissionRulesController, 'remove', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      // FileRulesController: GET readable; create/remove require OrgUpdateGuard.
      [FileRulesController, 'list', [OrgAccessGuard.name]],
      [FileRulesController, 'create', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [FileRulesController, 'remove', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      // AppsController: GET readable; create/update/remove/verify require OrgUpdateGuard.
      [AppsController, 'list', [OrgAccessGuard.name]],
      [AppsController, 'get', [OrgAccessGuard.name]],
      [AppsController, 'create', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [AppsController, 'update', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [AppsController, 'remove', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [AppsController, 'verify', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      // AccountsController: GET readable; update/remove/verify require OrgUpdateGuard.
      [AccountsController, 'list', [OrgAccessGuard.name]],
      [AccountsController, 'get', [OrgAccessGuard.name]],
      [AccountsController, 'update', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [AccountsController, 'remove', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      [AccountsController, 'verify', [OrgAccessGuard.name, OrgUpdateGuard.name]],
      // PreviewController: list readable; listPorts and all mutations require DeskWriteGuard.
      [PreviewController, 'list', [OrgAccessGuard.name]],
      [PreviewController, 'listPorts', [OrgAccessGuard.name, DeskWriteGuard.name]],
      [PreviewController, 'createStatic', [OrgAccessGuard.name, DeskWriteGuard.name]],
      [PreviewController, 'createProxy', [OrgAccessGuard.name, DeskWriteGuard.name]],
      [PreviewController, 'createExternal', [OrgAccessGuard.name, DeskWriteGuard.name]],
      [PreviewController, 'remove', [OrgAccessGuard.name, DeskWriteGuard.name]],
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

    // Read-only endpoints stay readable without write guards.
    for (const [controller, method] of [
      [ContentGuardController, 'get'],
      [ContentGuardController, 'list'],
      [ContentGuardController, 'releases'],
      [PermissionRulesController, 'list'],
      [FileRulesController, 'list'],
      [AppsController, 'list'],
      [AppsController, 'get'],
      [AccountsController, 'list'],
      [AccountsController, 'get'],
    ] as Array<[ControllerClass, string]>) {
      expect(guards(controller, method)).not.toContain(OrgUpdateGuard.name);
    }
    expect(guards(PreviewController, 'list')).not.toContain(DeskWriteGuard.name);
    expect(guards(ModePresetsController, 'list')).not.toContain(AgentManageGuard.name);
  });

  test('every non-public :orgId route across API_CONTROLLERS carries an org membership guard', () => {
    const result = auditOrgMembershipGuards();
    expect(result.violations).toEqual([]);
    expect(result.staleAllowlist).toEqual([]);
  });

  test('every non-public mutating :orgId handler across API_CONTROLLERS carries a write capability guard or is explicitly audited', () => {
    const result = auditOrgMutatingGuards();
    expect(result.violations).toEqual([]);
    expect(result.staleAllowlist).toEqual([]);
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
