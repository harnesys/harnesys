import { z } from 'zod';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

const MEMBER_ROLES = ['owner', 'admin', 'operator', 'viewer'] as const;
const MEMBER_ROLE_FILTERS = [...MEMBER_ROLES, 'custom'] as const;

export const ORG_MEMBER_ACTIONS = ['list', 'update', 'remove'] as const;
export type OrgMemberAction = (typeof ORG_MEMBER_ACTIONS)[number];

const memberUpdateSchema = z
  .object({
    userId: z.string().min(1),
    role: z.enum(MEMBER_ROLES).optional(),
    capabilities: z.array(z.string()).optional(),
  })
  .refine((value) => (value.role === undefined) !== (value.capabilities === undefined), {
    message: 'provide exactly one of role or capabilities',
  });

const memberRemoveSchema = z.object({
  userId: z.string().min(1),
  confirm: z.boolean(),
  acknowledge: z.boolean().optional(),
});

function actionOf(input: unknown): unknown {
  return (input as { action?: unknown } | undefined)?.action;
}

function hasAction(value: unknown): value is OrgMemberAction {
  return typeof value === 'string' && (ORG_MEMBER_ACTIONS as readonly unknown[]).includes(value);
}

function operationsForAction(action: unknown): string[] {
  if (action === 'list') {
    return ['read'];
  }
  if (action === 'update' || action === 'remove') {
    return ['write'];
  }
  return [];
}

function sideEffectForAction(action: unknown): SideEffect {
  if (action === 'remove') {
    return 'destructive';
  }
  if (action === 'update') {
    return 'write';
  }
  return 'read';
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${ORG_MEMBER_ACTIONS.join(', ')}. Use action "list" to read people, "update" to replace one person's access set, or "remove" to offboard a person.`;
}

type MemberInput = Record<string, unknown>;

async function executeList(deps: CreateOrgAdminToolsParams, input: MemberInput): Promise<unknown> {
  const all = await deps.admin.memberList(deps.resolveScope());
  const filters = input as {
    query?: string;
    role?: string;
    limit?: number;
    offset?: number;
  };
  if (
    filters.query === undefined &&
    filters.role === undefined &&
    filters.limit === undefined &&
    filters.offset === undefined
  ) {
    return all;
  }
  const needle = filters.query?.toLowerCase();
  const matched = all.filter((member) => {
    if (filters.role !== undefined && member.role !== filters.role) {
      return false;
    }
    if (needle !== undefined) {
      const haystack = `${member.login} ${member.name} ${member.userId}`.toLowerCase();
      if (!haystack.includes(needle)) {
        return false;
      }
    }
    return true;
  });
  const limit = filters.limit ?? 100;
  const offset = filters.offset ?? 0;
  const items = matched.slice(offset, offset + limit);
  return {
    items,
    count: items.length,
    total: matched.length,
    offset,
    limit,
    ...(offset + items.length < matched.length ? { nextOffset: offset + items.length } : {}),
  };
}

async function executeUpdate(
  deps: CreateOrgAdminToolsParams,
  input: MemberInput,
): Promise<unknown> {
  const parsed = memberUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.memberUpdate(deps.resolveScope(), parsed.data);
}

async function executeRemove(
  deps: CreateOrgAdminToolsParams,
  input: MemberInput,
): Promise<unknown> {
  const parsed = memberRemoveSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  await deps.admin.memberRemove(deps.resolveScope(), parsed.data);
  return { ok: true, userId: parsed.data.userId };
}

async function executeOrgMember(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const input = (raw ?? {}) as MemberInput & { action?: unknown };
  const action = input.action;
  if (!hasAction(action)) {
    throw new Error(invalidActionError(action));
  }
  switch (action) {
    case 'list':
      return await executeList(deps, input);
    case 'update':
      return await executeUpdate(deps, input);
    case 'remove':
      return await executeRemove(deps, input);
    default:
      throw new Error(invalidActionError(action));
  }
}

export function createOrgMemberTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_member', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Manage org people (not agent actors) by action. action "list": read people with userId, login, name, color, capabilities, updatedAt and the derived role preset owner|admin|operator|viewer|custom; the userId is the target for action "update" and "remove" (unit membership tools take actor ids instead); reading does not expose secrets or sessions; with no filters returns the raw member array (backward compatible), and passing any of query (case-insensitive substring over login/name/userId), role (owner|admin|operator|viewer|custom), limit (default 100, max 200) or offset (default 0) returns a paginated envelope { items, count, total, offset, limit, nextOffset? } where total is the number of matching members and nextOffset appears when more remain. action "update": replace one person's whole access set with exactly one of role (owner|admin|operator|viewer preset) or capabilities (full replacement array; unknown names are refused); returns userId, capabilities, derived role; read back with action "list"; never changes units, boards or approvals; last-owner guard: refused when no member would keep org.delete, grant it to another member first. action "remove": destructive — remove a person from the org; requires confirm=true; removes every unit membership (a unit they lead promotes a deputy automatically), unassigns open cards, cleans thread membership and deletes the membership record; sessions are revoked only when this was their last org (logins are account-wide); the actor stays as 'departed', history preserved; while consequences remain (open cards, agents they own, escalation steps targeting them) the server refuses unless acknowledge=true, and the refusal lists exactly what is affected: read it, then retry with acknowledge=true; last-owner guard: removing the only member with org.delete is refused regardless of acknowledge, grant org.delete to another member first; does not delete an agent (use the agents tools); irreversible without a new invitation.`,
      operations: ['read', 'write'],
      operationsFor: (input) => operationsForAction(actionOf(input)),
      sideEffect: 'destructive',
      sideEffectFor: (input) => sideEffectForAction(actionOf(input)),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...ORG_MEMBER_ACTIONS],
            description:
              'list = read people (read); update = replace one person role preset or capability set (write); remove = offboard a person (destructive, requires confirm=true and acknowledge=true on impact).',
          },
          userId: {
            type: 'string',
            description: 'Person userId from action "list". Required for update and remove.',
          },
          query: {
            type: 'string',
            description: 'list: Case-insensitive substring filter over login, name and userId',
          },
          role: {
            type: 'string',
            enum: [...MEMBER_ROLE_FILTERS],
            description:
              'list: only return members with this derived role. update: apply this role preset as the exact capability set (owner|admin|operator|viewer; custom is list-only).',
          },
          capabilities: {
            type: 'array',
            items: { type: 'string' },
            description:
              'update: Full replacement capability set; unknown names are refused. Provide exactly one of role or capabilities.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 200,
            description: 'list: Maximum members to return (default 100, max 200)',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'list: Number of matching members to skip (default 0)',
          },
          confirm: {
            type: 'boolean',
            description: 'remove: Must be true; the server refuses false or omitted.',
          },
          acknowledge: {
            type: 'boolean',
            description:
              'remove: Pass true to proceed after a refusal lists the remaining consequences (open cards, owned agents, escalation steps).',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      execute: async (raw) => runGuard(() => executeOrgMember(deps, raw)),
    }),
  ];
}
