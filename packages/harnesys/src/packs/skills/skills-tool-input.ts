import type { SideEffect } from '../../ports/tools.ts';
import type { SkillsListEntry } from './skills-ports.ts';

export function actorFor(ctx: { agentId?: string }): string {
  return `agent:${ctx.agentId ?? '_'}`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const DEFAULT_SEARCH_LIMIT = 10;
const MAX_SEARCH_LIMIT = 50;
export const SKILL_TIERS = ['personal', 'org', 'system', 'host', 'source', 'plugin'] as const;
export const SKILL_ACTIONS = [
  'create',
  'list',
  'get',
  'history',
  'update',
  'propose_update',
  'delete',
  'install',
  'search',
] as const;
export type SkillTier = (typeof SKILL_TIERS)[number];
export type SkillAction = (typeof SKILL_ACTIONS)[number];
export interface SkillsToolInput {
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
  rationale?: string;
  files?: { path: string; content: string }[];
  note?: string;
  scope?: unknown;
}

export function parseSkillScope(value: unknown): 'org' | 'personal' {
  return value === 'personal' ? 'personal' : 'org';
}

export function searchLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_SEARCH_LIMIT;
  }
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(value)));
}

export function parseSkillTier(value: unknown): { tier?: SkillTier } | { error: string } {
  if (value === undefined) {
    return {};
  }
  if (typeof value !== 'string' || !(SKILL_TIERS as readonly string[]).includes(value)) {
    return { error: `tier must be one of: ${SKILL_TIERS.join(', ')}` };
  }
  return { tier: value as SkillTier };
}

export function matchesSkillQuery(skill: SkillsListEntry, needle: string): boolean {
  const origin = skill.origin;
  let originText: string = origin.kind;
  if (origin.kind === 'source') {
    originText = `${origin.kind} ${origin.sourceName}`;
  } else if (origin.kind === 'plugin') {
    originText = `${origin.kind} ${origin.pluginName}`;
  }
  return `${skill.name} ${originText}`.toLowerCase().includes(needle);
}

export function hasAction(value: unknown): value is SkillAction {
  return typeof value === 'string' && (SKILL_ACTIONS as readonly string[]).includes(value);
}

export function isWriteAction(action: unknown): boolean {
  return (
    action === 'create' ||
    action === 'update' ||
    action === 'propose_update' ||
    action === 'delete' ||
    action === 'install'
  );
}

export function invalidActionError(action: unknown): string {
  return `unknown action: ${JSON.stringify(action)}; valid actions: ${SKILL_ACTIONS.join(', ')}. Use action "create" (name, description, whenToUse, instructions), "list" (tier/query/limit/offset), "get" (name), "history" (name), "update" (name + changed fields), "propose_update" (name, rationale + proposed fields), "delete" (name), "install" (source, ref?, skill?, all?) or "search" (query, limit?).`;
}

export function operationsForAction(action: unknown): string[] {
  switch (action) {
    case 'create':
    case 'update':
    case 'propose_update':
    case 'delete':
      return ['fs.write'];
    case 'install':
      return ['network', 'fs.write'];
    case 'search':
      return ['network'];
    case 'list':
    case 'get':
    case 'history':
      return [];
    default:
      return [];
  }
}

export function sideEffectForAction(action: unknown): SideEffect {
  return isWriteAction(action) ? 'write' : 'read';
}
