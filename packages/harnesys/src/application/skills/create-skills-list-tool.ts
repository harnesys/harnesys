import type { SkillSummary } from '../../domain/skill.ts';
import { CONSOLE_LOGGER, type Logger } from '../../ports/logger.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';

export const DEFAULT_SKILLS_LIST_LIMIT = 20;
export const MAX_SKILLS_LIST_LIMIT = 100;

export interface SkillsListToolOptions {
  logger?: Logger;
}

interface SkillsListInput {
  query?: string;
  after?: string;
  limit?: number;
}

interface ListedSkill {
  name: string;
  id: string;
  origin: string;
  description: string;
  whenToUse?: string;
}

function clampLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SKILLS_LIST_LIMIT;
  }
  return Math.min(MAX_SKILLS_LIST_LIMIT, Math.max(1, Math.floor(value)));
}

function matchesQuery(skill: SkillSummary, query: string): boolean {
  const haystack = `${skill.name}\n${skill.description}\n${skill.whenToUse ?? ''}`.toLowerCase();
  return haystack.includes(query);
}

function toListed(skill: SkillSummary): ListedSkill {
  return {
    name: skill.name,
    id: skill.name,
    origin: skill.origin ?? 'org',
    description: skill.description,
    ...(skill.whenToUse !== undefined ? { whenToUse: skill.whenToUse } : {}),
  };
}

export function createSkillsListTool(
  registry: SkillRegistry,
  options?: SkillsListToolOptions,
): ToolDefinition {
  const logger = options?.logger ?? CONSOLE_LOGGER;
  return tool('skills_list', {
    group: 'skills',
    description:
      'List available organization skills. Before starting any task that might match a specialized workflow, call this first. Returns compact entries only: name, id, origin, description and whenToUse (no bodies or files — call load_skill for the full text). Supports keyset pagination with `after`.',
    sideEffect: 'read',
    input: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filter by name, description or when_to_use' },
        after: {
          type: 'string',
          description: 'Keyset cursor: last skill name from the previous page (exclusive)',
        },
        limit: {
          type: 'integer',
          description: `Page size (default ${DEFAULT_SKILLS_LIST_LIMIT}, max ${MAX_SKILLS_LIST_LIMIT})`,
        },
      },
    },
    async execute(input) {
      const parsed = (input ?? {}) as SkillsListInput;
      const query = typeof parsed.query === 'string' ? parsed.query.trim().toLowerCase() : '';
      const after = typeof parsed.after === 'string' ? parsed.after : undefined;
      const limit = clampLimit(parsed.limit);
      let summaries: SkillSummary[];
      try {
        await registry.reload();
        summaries = await registry.list();
      } catch (error) {
        return {
          error: true,
          code: 'SKILLS_UNAVAILABLE',
          message: error instanceof Error ? error.message : String(error),
        };
      }
      const sorted = summaries
        .filter((skill) => skill.disableModelInvocation !== true)
        .filter((skill) => (query.length > 0 ? matchesQuery(skill, query) : true))
        .sort((a, b) => a.name.localeCompare(b.name));
      const candidates =
        after === undefined
          ? sorted
          : sorted.filter((skill) => skill.name.localeCompare(after) > 0);
      const page = candidates.slice(0, limit);
      const nextAfter = candidates.length > page.length ? page[page.length - 1]?.name : undefined;
      if (page.length === 0) {
        logger.info('[skills] skills_list returned no results', {
          query: query.length > 0 ? query : undefined,
          after,
        });
      }
      return {
        skills: page.map(toListed),
        total: sorted.length,
        ...(nextAfter !== undefined ? { nextAfter } : {}),
      };
    },
  });
}
