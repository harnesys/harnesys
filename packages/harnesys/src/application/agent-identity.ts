import type { AgentDefinition } from '../domain/agent-definition.ts';
import { LOAD_SKILL_ALIAS, LOAD_SKILL_TOOL } from '../domain/content-guard.ts';
import type { PackRegistration } from '../domain/pack.ts';
import type { Logger } from '../ports/logger.ts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { createCapabilityNoteProvider } from './capability-digest.ts';
import type { ExplainEntry } from './capability-explain.ts';
import { projectToolRegistry } from './capability-explain.ts';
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

export function sanctionedSkillsOf(def: AgentDefinition): ReadonlySet<string> {
  return new Set([
    ...(def.modeSkills ?? []),
    ...(def.skills ?? []),
    ...(def.requestedSkills ?? []),
  ]);
}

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
  skillsV2?: boolean;
  skillsPolicy?: 'open' | 'restricted';
  skillsEnabled?: boolean;
}
export function makeLoadSkillServiceTools(
  def: AgentDefinition,
  fsSkills: SkillRegistry | undefined,
  packOutputs: PackRunOutput[],
  boundaries?: CapabilityBoundaries,
  options?: { openAccess?: boolean; sanctioned?: ReadonlySet<string> },
): [ToolDefinition, ToolDefinition] {
  const loadSkill = createLoadSkillTool(
    effectiveSkillRegistry(def, fsSkills, packOutputs, {
      ...(options?.openAccess === true ? { openAccess: true } : {}),
    }),
    {
      ...(fsSkills === undefined ? {} : { installed: fsSkills }),
      ...(boundaries !== undefined ? { boundaries } : {}),
      ...(options?.sanctioned !== undefined ? { sanctioned: options.sanctioned } : {}),
    },
  );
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
  if (!registry.has(LOAD_SKILL_TOOL)) {
    return;
  }
  const enabled = selectPackOutputs(def, set.packOutputs).enabled;
  const [loadSkill] = makeLoadSkillServiceTools(def, fsSkills, enabled, set.boundaries, {
    openAccess: set.openSkills,
    sanctioned: sanctionedSkillsOf(def),
  });
  registry.set(LOAD_SKILL_TOOL, loadSkill);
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
    makeLoadTools: (registry: RunRegistry) => createLoadToolsTool(projectToolRegistry(registry)),
    ...(ctx.permissions !== undefined ? { permissions: ctx.permissions } : {}),
    ...(ctx.skillsV2 !== undefined ? { skillsV2: ctx.skillsV2 } : {}),
    ...(ctx.skillsPolicy !== undefined ? { skillsPolicy: ctx.skillsPolicy } : {}),
    ...(ctx.skillsEnabled !== undefined ? { skillsEnabled: ctx.skillsEnabled } : {}),
  };
  const fsSkills = ctx.fsSkills;
  const openAccess = ctx.skillsV2 === true && ctx.skillsPolicy !== 'restricted';
  universe.makeLoadSkill = (packOutputs) =>
    makeLoadSkillServiceTools(def, fsSkills, packOutputs, undefined, {
      openAccess,
      sanctioned: sanctionedSkillsOf(def),
    });
  const set = resolveCapabilitySet(def, universe);
  if (set.fatal.length > 0) {
    ctx.logger?.warn(`[capabilities] ${set.fatal.join('; ')}`);
  }
  const toolRegistry = projectToolRegistry(set.registry);
  bindCapabilitySetTools(def, set, toolRegistry, fsSkills);
  return {
    toolRegistry,
    packOutputs: set.packOutputs,
    explain: set.explain,
    capabilitySet: set,
  };
}
