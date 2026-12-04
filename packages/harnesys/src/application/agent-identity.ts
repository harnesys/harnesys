import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { PackRegistration } from '../domain/pack.ts';
import type { Logger } from '../ports/logger.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { createCapabilityNoteProvider } from './capability-digest.ts';
import type { ExplainEntry } from './capability-explain.ts';
import type { CapabilitySet, CapabilityUniverse, RunRegistry } from './capability-set.ts';
import { resolveCapabilitySet } from './capability-set.ts';
import type { LlmNoteProvider } from './llm-notes.ts';
import type { PackRunMap, PackRunOutput } from './packs/pack-run.ts';
import { effectiveSkillRegistry, selectPackOutputs } from './packs/pack-run.ts';
import { createLoadSkillTool } from './skills/create-load-skill-tool.ts';
import type { CapabilityBoundaries } from './tool-availability.ts';
import { createLoadToolsTool } from './tools/create-load-tools-tool.ts';
import { LOAD_TOOLS_NAME } from './tools/exposure.ts';
import { aliasTool } from './tools/tool-alias.ts';

const LOAD_SKILL_NAME = 'load_skill';
const LOAD_SKILL_ALIAS = 'Skill';
export interface AgentIdentity {
  toolRegistry: Map<string, ToolDefinition>;
  packOutputs: PackRunMap;
  explain: ExplainEntry[];
  capabilitySet: CapabilitySet;
}
export interface ResolveAgentIdentityCtx {
  baseRegistry: Map<string, ToolDefinition>;
  registrations: PackRegistration[];
  fsSkills?: SkillRegistry;
  permissions?: PermissionMap;
  logger?: Logger;
}
export function makeLoadSkillServiceTools(
  def: AgentDefinition,
  fsSkills: SkillRegistry | undefined,
  packOutputs: PackRunOutput[],
  boundaries?: CapabilityBoundaries,
): [ToolDefinition, ToolDefinition] {
  const loadSkill = createLoadSkillTool(effectiveSkillRegistry(def, fsSkills, packOutputs), {
    ...(fsSkills === undefined ? {} : { installed: fsSkills }),
    ...(boundaries !== undefined ? { boundaries } : {}),
  });
  return [loadSkill, aliasTool(loadSkill, LOAD_SKILL_ALIAS)];
}
export function capabilityNoteProviders(set: CapabilitySet): LlmNoteProvider[] {
  return [createCapabilityNoteProvider(set.explain, new Set(set.registry.keys()))];
}
export function bindCapabilitySetTools(
  def: AgentDefinition,
  set: CapabilitySet,
  registry: Map<string, ToolDefinition>,
  fsSkills: SkillRegistry | undefined,
): void {
  if (registry.has(LOAD_TOOLS_NAME)) {
    registry.set(
      LOAD_TOOLS_NAME,
      createLoadToolsTool(registry, {
        ...(set.discoverTool !== undefined ? { discover: set.discoverTool } : {}),
        boundaries: set.boundaries,
      }),
    );
  }
  if (!registry.has(LOAD_SKILL_NAME)) {
    return;
  }
  const enabled = selectPackOutputs(def, set.packOutputs).enabled;
  const [loadSkill] = makeLoadSkillServiceTools(def, fsSkills, enabled, set.boundaries);
  registry.set(LOAD_SKILL_NAME, loadSkill);
  if (registry.has(LOAD_SKILL_ALIAS)) {
    registry.set(LOAD_SKILL_ALIAS, aliasTool(loadSkill, LOAD_SKILL_ALIAS));
  }
}
export function resolveAgentIdentity(
  def: AgentDefinition,
  ctx: ResolveAgentIdentityCtx,
): AgentIdentity {
  const universe: CapabilityUniverse = {
    registrations: ctx.registrations,
    baseRegistry: ctx.baseRegistry,
    roster: [],
    fsSkills: ctx.fsSkills,
    makeLoadTools: (registry: RunRegistry) => createLoadToolsTool(flatRegistry(registry)),
    ...(ctx.permissions !== undefined ? { permissions: ctx.permissions } : {}),
  };
  const fsSkills = ctx.fsSkills;
  universe.makeLoadSkill = (packOutputs) => makeLoadSkillServiceTools(def, fsSkills, packOutputs);
  const set = resolveCapabilitySet(def, universe);
  if (set.fatal.length > 0) {
    ctx.logger?.warn(`[capabilities] ${set.fatal.join('; ')}`);
  }
  const toolRegistry = flatRegistry(set.registry);
  bindCapabilitySetTools(def, set, toolRegistry, fsSkills);
  return {
    toolRegistry,
    packOutputs: set.packOutputs,
    explain: set.explain,
    capabilitySet: set,
  };
}
function flatRegistry(registry: RunRegistry): Map<string, ToolDefinition> {
  return new Map(
    [...registry].map(([name, entry]) => [name, { ...entry.def, exposure: entry.exposure }]),
  );
}
