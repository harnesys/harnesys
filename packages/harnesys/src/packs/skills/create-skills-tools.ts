import { lintSkill } from '../../application/skills/lint-skill.ts';
import type { SideEffect, ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { SkillsListEntry, SkillsPackPorts } from './skills-ports.ts';

function actorFor(ctx: { agentId?: string }): string {
  return `agent:${ctx.agentId ?? '_'}`;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const DEFAULT_SEARCH_LIMIT = 10;
const MAX_SEARCH_LIMIT = 50;
export const SKILL_TIERS = ['org', 'system', 'host', 'source', 'plugin'] as const;
export const SKILL_ACTIONS = ['create', 'list', 'delete', 'install', 'search'] as const;
type SkillTier = (typeof SKILL_TIERS)[number];
type SkillAction = (typeof SKILL_ACTIONS)[number];
interface SkillsToolInput {
  action?: unknown;
  name?: string;
  description?: string;
  whenToUse?: string;
  instructions?: string;
  tier?: unknown;
  query?: string;
  limit?: number;
  offset?: number;
  source?: string;
  ref?: string;
  skill?: string;
  all?: boolean;
}

function searchLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_SEARCH_LIMIT;
  }
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(value)));
}

function parseSkillTier(value: unknown): { tier?: SkillTier } | { error: string } {
  if (value === undefined) {
    return {};
  }
  if (typeof value !== 'string' || !(SKILL_TIERS as readonly string[]).includes(value)) {
    return { error: `tier must be one of: ${SKILL_TIERS.join(', ')}` };
  }
  return { tier: value as SkillTier };
}

function matchesSkillQuery(skill: SkillsListEntry, needle: string): boolean {
  const origin = skill.origin;
  let originText: string = origin.kind;
  if (origin.kind === 'source') {
    originText = `${origin.kind} ${origin.sourceName}`;
  } else if (origin.kind === 'plugin') {
    originText = `${origin.kind} ${origin.pluginName}`;
  }
  return `${skill.name} ${originText}`.toLowerCase().includes(needle);
}

function hasAction(value: unknown): value is SkillAction {
  return typeof value === 'string' && (SKILL_ACTIONS as readonly string[]).includes(value);
}

function isWriteAction(action: unknown): boolean {
  return action === 'create' || action === 'delete' || action === 'install';
}

function invalidActionError(action: unknown): string {
  return `unknown action: ${JSON.stringify(action)}; valid actions: ${SKILL_ACTIONS.join(', ')}. Use action "create" (name, description, whenToUse, instructions), "list" (tier/query/limit/offset), "delete" (name), "install" (source, ref?, skill?, all?) or "search" (query, limit?).`;
}

function operationsForAction(action: unknown): string[] {
  switch (action) {
    case 'create':
    case 'delete':
      return ['fs.write'];
    case 'install':
      return ['network', 'fs.write'];
    case 'search':
      return ['network'];
    case 'list':
      return [];
    default:
      return [];
  }
}

function sideEffectForAction(action: unknown): SideEffect {
  return isWriteAction(action) ? 'write' : 'read';
}

async function runCreate(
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
  const result = await ports.createSkill({
    orgId,
    actor: actorFor(ctx),
    body: {
      name: parsed.name,
      description: parsed.description,
      whenToUse: parsed.whenToUse.trim(),
      instructions: parsed.instructions,
    },
  });
  return lint.warnings.length > 0 ? { ...result, warnings: lint.warnings } : result;
}

async function runList(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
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

async function runDelete(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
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
  await ports.deleteSkill({ orgId, name: parsed.name });
  return { deleted: parsed.name };
}

async function runInstall(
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

async function runSearch(ports: SkillsPackPorts, parsed: SkillsToolInput): Promise<unknown> {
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

export function createSkillsTools(ports: SkillsPackPorts): ToolDefinition[] {
  return [
    tool('skills', {
      group: 'skills',
      description:
        'Manage and discover organization skills by action. ' +
        'action="list" (read) lists visible skills across tiers (org, system, host, sources, plugins) as compact entries: name, origin, installedFrom, updateAvailable; no bodies — use load_skill for full text. Filter with tier (org|system|host|source|plugin) and query (case-insensitive over name and origin), paginate with limit (default 100, max 200) and offset (default 0); returns { skills, count, total, offset, limit, nextOffset? }. ' +
        'action="search" (read, network) searches the public skills.sh registry for query (at least 2 characters); ranked hits with install counts and repository URLs, limit default 10 max 50, trimmed results add `more`, plus optional `degraded`/`hint`; feed a hit into action="install". ' +
        'action="create" (fs.write) creates an org skill from name (kebab-case), description, required whenToUse (primary discovery trigger) and markdown instructions; returns { name, warnings? }. ' +
        'action="delete" (fs.write) deletes an org-owned skill by name exactly as returned by action="list"; other tiers are refused and the error names the tier (e.g. "skill is managed outside the organization: system"). ' +
        'action="install" (network, fs.write) installs skills into the org from source: a git repository URL or GitHub owner/repo shorthand, optional ref and optional selection: skill (name or full subPath from the candidate list), all: true, or omit both when the repo has one skill; with several candidates and no selection it returns the candidate list instead of installing.',
      operations: ['network', 'fs.write'],
      operationsFor: (input) => operationsForAction((input as SkillsToolInput | undefined)?.action),
      sideEffect: 'write',
      sideEffectFor: (input) => sideEffectForAction((input as SkillsToolInput | undefined)?.action),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...SKILL_ACTIONS],
            description:
              'create = add an org skill; list = list visible skills; delete = remove an org-owned skill; install = install from a git repo; search = search the skills.sh registry.',
          },
          name: {
            type: 'string',
            description:
              'create: kebab-case skill name, e.g. "release-checklist". delete: skill name exactly as returned by action="list".',
          },
          description: {
            type: 'string',
            description: 'create: one-sentence description of what the skill does.',
          },
          whenToUse: {
            type: 'string',
            description:
              'create (required): concrete trigger guidance — situations, keywords or task types that should match this skill.',
          },
          instructions: {
            type: 'string',
            description: 'create: markdown body of SKILL.md.',
          },
          tier: {
            type: 'string',
            enum: [...SKILL_TIERS],
            description:
              'list: only return skills from this origin tier: org, system, host, source or plugin.',
          },
          query: {
            type: 'string',
            description:
              'list: case-insensitive substring over skill name and origin kind/sourceName/pluginName. search: skills.sh search query, at least 2 characters.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 200,
            description:
              'list: maximum skills to return (default 100, max 200). search: maximum hits to return (default 10, max 50).',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'list: number of matching skills to skip (default 0).',
          },
          source: {
            type: 'string',
            description: 'install: repository URL or GitHub owner/repo shorthand.',
          },
          ref: {
            type: 'string',
            description: 'install: optional branch, tag, or commit.',
          },
          skill: {
            type: 'string',
            description:
              'install: skill from a multi-skill repo — its name or full subPath exactly as listed in the candidate list (e.g. ".agents/skills/market-research"). If several candidates share a name, pass the full subPath of the one you want.',
          },
          all: {
            type: 'boolean',
            description: 'install: install every candidate skill found in the repo.',
          },
        },
        required: ['action'],
      },
      async execute(input, ctx) {
        const parsed = (input ?? {}) as SkillsToolInput;
        try {
          const action = parsed.action;
          if (!hasAction(action)) {
            return { error: invalidActionError(action) };
          }
          if (action === 'create') {
            return await runCreate(ports, parsed, ctx);
          }
          if (action === 'list') {
            return await runList(ports, parsed);
          }
          if (action === 'delete') {
            return await runDelete(ports, parsed);
          }
          if (action === 'install') {
            return await runInstall(ports, parsed, ctx);
          }
          if (action === 'search') {
            return await runSearch(ports, parsed);
          }
          return { error: invalidActionError(action) };
        } catch (err) {
          return { error: errorMessage(err) };
        }
      },
    }),
  ];
}
