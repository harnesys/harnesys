import { lintSkill } from '../../application/skills/lint-skill.ts';
import type { SkillsPackPorts } from './skills-ports.ts';
import {
  actorFor,
  matchesSkillQuery,
  parseSkillScope,
  parseSkillTier,
  type SkillsToolInput,
  searchLimit,
} from './skills-tool-input.ts';

export async function runCreate(
  ports: SkillsPackPorts,
  parsed: SkillsToolInput,
  ctx: { agentId?: string },
): Promise<unknown> {
  if (typeof parsed.name !== 'string' || parsed.name.trim().length === 0) {
    return {
      error:
        'action "create" requires name (kebab-case skill name, e.g. "release-checklist"); retry with name.',
    };
  }
  if (typeof parsed.description !== 'string') {
    return { error: 'action "create" requires description; retry with description.' };
  }
  if (typeof parsed.instructions !== 'string') {
    return { error: 'action "create" requires instructions; retry with instructions.' };
  }
  const lint = lintSkill({
    name: parsed.name,
    description: parsed.description,
    ...(parsed.whenToUse !== undefined ? { whenToUse: parsed.whenToUse } : {}),
    instructions: parsed.instructions,
  });
  if (lint.errors.length > 0) {
    return { error: `skill lint failed: ${lint.errors.join('; ')}` };
  }
  if (typeof parsed.whenToUse !== 'string' || parsed.whenToUse.trim().length === 0) {
    return {
      error: 'whenToUse is required and must explain when the skill should be used',
    };
  }
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  const scope = parseSkillScope(parsed.scope);
  const result = await ports.createSkill({
    orgId,
    actor: actorFor(ctx),
    ...(scope === 'personal' ? { scope: 'personal' as const } : {}),
    body: {
      name: parsed.name,
      description: parsed.description,
      whenToUse: parsed.whenToUse.trim(),
      instructions: parsed.instructions,
    },
  });
  return lint.warnings.length > 0 ? { ...result, warnings: lint.warnings } : result;
}

export async function runList(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  const tier = parseSkillTier(parsed.tier);
  if ('error' in tier) {
    return tier;
  }
  const result = await ports.listSkills(orgId);
  const needle = parsed.query?.toLowerCase();
  const matched = result.skills
    .filter((skill) => tier.tier === undefined || skill.origin.kind === tier.tier)
    .filter((skill) => needle === undefined || matchesSkillQuery(skill, needle));
  const limit = parsed.limit ?? 100;
  const offset = parsed.offset ?? 0;
  const skills = matched.slice(offset, offset + limit);
  const nextOffset = offset + skills.length;
  return {
    skills,
    count: skills.length,
    total: matched.length,
    offset,
    limit,
    ...(nextOffset < matched.length ? { nextOffset } : {}),
  };
}

export async function runDelete(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
  if (typeof parsed.name !== 'string' || parsed.name.trim().length === 0) {
    return {
      error:
        'action "delete" requires name (skill name exactly as returned by skills action "list"); retry with name.',
    };
  }
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  const scope = parseSkillScope(parsed.scope);
  await ports.deleteSkill({
    orgId,
    name: parsed.name,
    ...(scope === 'personal' ? { scope: 'personal' as const } : {}),
  });
  return { deleted: parsed.name };
}

export async function runInstall(
  ports: SkillsPackPorts,
  parsed: SkillsToolInput,
  ctx: { agentId?: string },
): Promise<unknown> {
  if (typeof parsed.source !== 'string' || parsed.source.trim().length === 0) {
    return {
      error:
        'action "install" requires source (repository URL or GitHub owner/repo shorthand); retry with source.',
    };
  }
  const orgId = ports.resolveOrgId();
  if (orgId === undefined) {
    return { error: 'organization scope is not available' };
  }
  return await ports.installSkill({
    orgId,
    actor: actorFor(ctx),
    source: parsed.source,
    ...(parsed.ref !== undefined ? { ref: parsed.ref } : {}),
    ...(parsed.skill !== undefined ? { skill: parsed.skill } : {}),
    ...(parsed.all !== undefined ? { all: parsed.all } : {}),
  });
}

export async function runSearch(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
  if (typeof parsed.query !== 'string') {
    return {
      error:
        'action "search" requires query (search query, at least 2 characters); retry with query.',
    };
  }
  const result = await ports.searchSkills(parsed.query);
  const limit = searchLimit(parsed.limit);
  const results = result.results.slice(0, limit);
  const more = result.results.length - results.length;
  return {
    results,
    ...(more > 0 ? { more } : {}),
    ...(result.degraded === undefined ? {} : { degraded: result.degraded }),
    ...(result.hint === undefined ? {} : { hint: result.hint }),
  };
}
