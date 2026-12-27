import { describe, expect, test } from 'bun:test';
import { getGuardClasses } from '@harnesys/brix';
import { AccountsController } from '../rest/accounts.controller.ts';
import { AgentHooksController } from '../rest/agent-hooks.controller.ts';
import { AuditController } from '../rest/audit.controller.ts';
import { BrowserController } from '../rest/browser.controller.ts';
import { ContentController } from '../rest/content.controller.ts';
import { ContentGuardController } from '../rest/content-guard.controller.ts';
import { FileRulesController } from '../rest/file-rules.controller.ts';
import { FleetController } from '../rest/fleet.controller.ts';
import { FleetNodesController } from '../rest/fleet-nodes.controller.ts';
import { KnowledgeController } from '../rest/knowledge.controller.ts';
import { LspController } from '../rest/lsp.controller.ts';
import { McpController } from '../rest/mcp.controller.ts';
import { MemoryController, MemoryStatusController } from '../rest/memory.controller.ts';
import { PermissionRulesController } from '../rest/permission-rules.controller.ts';
import { PlacementQueueController } from '../rest/placement-queue.controller.ts';
import { PluginsController } from '../rest/plugins.controller.ts';
import { PromptsController } from '../rest/prompts.controller.ts';
import { ProvidersController } from '../rest/providers.controller.ts';
import { SkillsController } from '../rest/skills.controller.ts';
import { OrgTerminalsController, TerminalsController } from '../rest/terminals.controller.ts';
import { ToolchainController } from '../rest/toolchain.controller.ts';
import { UsageController } from '../rest/usage.controller.ts';
import { VaultController } from '../rest/vault.controller.ts';
import { DeskReadGuard, DeskWriteGuard } from './desk-access.guard.ts';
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
});
