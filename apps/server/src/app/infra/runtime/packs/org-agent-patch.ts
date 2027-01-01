import {
  AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY,
  AgentMaxStopAttemptsSchema,
} from '@harnesys/contracts';
import type { AgentCatalogPatch } from 'harnesys';
import {
  assertAllowedAgentConfig,
  stripHookConfig,
  validateDefaultModeId,
} from '../../../application/agents/agent.helpers.ts';
import {
  validateGuards,
  validatePermissions,
} from '../../../application/agents/agent-change-input.ts';
import { withPrimaryGraphModel } from '../../../application/agents/agent-graph.ts';
import type { AgentPatch, AgentRecord } from '../../../domain/agent/agent.ts';
import { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';

const OWNER_CONFIG_KEYS: Record<string, string> = {
  permissionsJson: 'permissions',
  permissions: 'permissions',
  guardsJson: 'guards',
  guards: 'guards',

  capabilitiesJson: 'packs',
  capabilities: 'packs',
  capabilitiesExplicit: 'packs',
  packs: 'packs',
  graphJson: 'graph',
  graph: 'graph',
  modesJson: 'modes',
  modes: 'modes',
  toolsJson: 'tools',
  tools: 'tools',
  budgetJson: 'budget',
  budget: 'budget',
  exposureJson: 'exposure',
  exposure: 'exposure',
  exposureDefault: 'exposure',
  selfAdministrationEnabled: 'self-administration',
};

export function buildConfigPatch(
  agent: AgentRecord,
  patch: AgentCatalogPatch,
): Record<string, unknown> | undefined {
  let config: Record<string, unknown> | undefined;
  if (patch.model !== undefined) {
    config = withPrimaryGraphModel(agent.config, patch.model);
  }
  if (patch.budget !== undefined) {
    config = { ...(config ?? agent.config), budgetJson: patch.budget };
  }
  if (patch.permissions !== undefined) {
    config = {
      ...(config ?? agent.config),
      permissionsJson: validatePermissions(patch.permissions),
    };
  }
  if (patch.guards !== undefined) {
    config = {
      ...(config ?? agent.config),
      guardsJson: validateGuards(patch.guards),
    };
  }
  if (patch.config !== undefined) {
    assertNoOwnerConfigKeys(patch.config);
    assertAllowedAgentConfig(patch.config);
    config = {
      ...(config ?? agent.config),
      ...stripHookConfig(patch.config),
    };
  }
  if (patch.tools !== undefined) {
    config = { ...(config ?? agent.config), toolsJson: patch.tools };
  }
  if (patch.maxStopAttempts !== undefined) {
    if (!AgentMaxStopAttemptsSchema.safeParse(patch.maxStopAttempts).success) {
      throw new Error('maxStopAttempts must be a non-negative integer');
    }
    config = {
      ...(config ?? agent.config),
      [AGENT_MAX_STOP_ATTEMPTS_CONFIG_KEY]: patch.maxStopAttempts,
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

function assertNoOwnerConfigKeys(config: Record<string, unknown>): void {
  const offender = Object.keys(OWNER_CONFIG_KEYS).find((key) => config[key] !== undefined);
  if (offender === undefined) {
    return;
  }
  const field = OWNER_CONFIG_KEYS[offender];
  if (field === 'permissions') {
    throw new Error(
      `permissions must be set via the permissions field as tool policy keys (tool:<toolName> or tool:<toolName>:<action>), not config.${offender}`,
    );
  }
  if (field === 'guards') {
    throw new Error(
      `guards must be set via the guards field as an array of guard rules, not config.${offender}`,
    );
  }
  if (field === 'self-administration') {
    throw new Error(
      `config.${offender} is owner-only; enable self-administration in the agent settings`,
    );
  }
  if (field === 'agent-administration') {
    throw new Error(
      `config.${offender} is owner-only; enable agent administration in the agent settings`,
    );
  }
  if (field === 'graph') {
    throw new Error(
      `config.${offender} is owner-only and cannot be set via agents_manage update; pass graph at creation with agents_create or edit it in the project UI`,
    );
  }
  if (field === 'modes') {
    throw new Error(
      `config.${offender} is owner-only and cannot be set via agents_manage update; edit modes in the project UI`,
    );
  }
  if (field === 'tools' || field === 'budget' || field === 'exposure') {
    throw new Error(
      `config.${offender} is owner-only and cannot be set via agents_manage update; use agent_change_set (changes.${field}) or the project UI`,
    );
  }
  throw new Error(
    `config.${offender} is owner-only and cannot be set via agents_manage update; use the project UI`,
  );
}
