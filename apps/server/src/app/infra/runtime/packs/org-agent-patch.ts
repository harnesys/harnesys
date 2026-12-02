import type { AgentCatalogPatch } from 'harnesys';
import {
  stripHookConfig,
  validateDefaultModeId,
} from '../../../application/agents/agent.helpers.ts';
import type { AgentPatch, AgentRecord } from '../../../domain/agent/agent.ts';
import { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';

const PERMISSIONS_CONFIG_KEYS = ['permissionsJson', 'permissions'] as const;

export function buildConfigPatch(
  agent: AgentRecord,
  patch: AgentCatalogPatch,
): Record<string, unknown> | undefined {
  let config: Record<string, unknown> | undefined;
  if (patch.model !== undefined) {
    config = { ...agent.config };
    if (patch.model.effort !== undefined) {
      config.effort = patch.model.effort;
    } else {
      delete config.effort;
    }
  }
  if (patch.budget !== undefined) {
    config = { ...(config ?? agent.config), budgetJson: patch.budget };
  }
  if (patch.permissions !== undefined) {
    config = { ...(config ?? agent.config), permissionsJson: patch.permissions };
  }
  if (patch.config !== undefined) {
    assertNoPermissionsInConfig(patch.config);
    config = {
      ...(config ?? agent.config),
      ...stripHookConfig(patch.config),
    };
  }
  return config;
}

export async function assignRegistryValidated(
  patch: AgentCatalogPatch,
  next: AgentPatch,
  modes: ModePresetRegistryPort | undefined,
  orgId: string,
): Promise<void> {
  if (patch.budgetUsdDaily !== undefined) {
    next.budgetUsdDaily = patch.budgetUsdDaily;
  }
  if (patch.status !== undefined) {
    next.status = patch.status;
  }
  if (patch.sharedSourceIds !== undefined) {
    next.sharedSourceIds = patch.sharedSourceIds;
  }
  if (patch.sourceLevels !== undefined) {
    next.sourceLevels = patch.sourceLevels;
  }
  if (patch.secretNames !== undefined) {
    next.secretNames = patch.secretNames;
  }
  if (patch.skills !== undefined) {
    next.skills = patch.skills;
  }
  if (patch.mcpServers !== undefined) {
    next.mcpServers = patch.mcpServers;
  }
  if (patch.enabledPlugins !== undefined) {
    next.enabledPlugins = patch.enabledPlugins;
  }
  if (patch.defaultModeId !== undefined) {
    if (!modes) {
      throw new Error('mode presets are not available in this host');
    }
    await validateDefaultModeId(modes, orgId, patch.defaultModeId);
    next.defaultModeId = patch.defaultModeId;
  }
}

function assertNoPermissionsInConfig(config: Record<string, unknown>): void {
  const offender = PERMISSIONS_CONFIG_KEYS.find((key) => config[key] !== undefined);
  if (offender !== undefined) {
    throw new Error(`permissions must be set via the permissions field, not config.${offender}`);
  }
}
