import { z } from 'zod';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

const MEMBER_ROLES = ['owner', 'admin', 'operator', 'viewer'] as const;
const MEMBER_ROLE_FILTERS = [...MEMBER_ROLES, 'custom'] as const;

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

export function createOrgMemberTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_member_list', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} List people (not agent actors) with userId, login, name, color, capabilities, updatedAt and the derived role preset owner|admin|operator|viewer|custom. The userId is the target for org_member_update and org_member_remove; unit membership tools take actor ids instead. Reading does not expose secrets or sessions. Called with no parameters returns the raw member array (backward compatible). Pass any of query (case-insensitive substring over login/name/userId), role (owner|admin|operator|viewer|custom), limit (default 100, max 200) or offset (default 0) to get a paginated envelope { items, count, total, offset, limit, nextOffset? } where total is the number of matching members and nextOffset appears when more remain.`,
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Case-insensitive substring filter over login, name and userId',
          },
          role: {
            type: 'string',
            enum: [...MEMBER_ROLE_FILTERS],
            description: 'Only return members with this derived role',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 200,
            description: 'Maximum members to return (default 100, max 200)',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'Number of matching members to skip (default 0)',
          },
        },
        additionalProperties: false,
      },
      execute: async (raw) =>
        runGuard(async () => {
          const all = await deps.admin.memberList(deps.resolveScope());
          const input = (raw ?? {}) as {
            query?: string;
            role?: string;
            limit?: number;
            offset?: number;
          };
          if (
            input.query === undefined &&
            input.role === undefined &&
            input.limit === undefined &&
            input.offset === undefined
          ) {
            return all;
          }
          const needle = input.query?.toLowerCase();
          const matched = all.filter((member) => {
            if (input.role !== undefined && member.role !== input.role) {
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
          const limit = input.limit ?? 100;
          const offset = input.offset ?? 0;
          const items = matched.slice(offset, offset + limit);
          return {
            items,
            count: items.length,
            total: matched.length,
            offset,
            limit,
            ...(offset + items.length < matched.length
              ? { nextOffset: offset + items.length }
              : {}),
          };
        }),
    }),
    tool('org_member_update', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Replace one person's whole access set with exactly one of role or capabilities. Returns userId, capabilities, derived role; read back with org_member_list. Never changes units, boards or approvals. Last-owner guard: refused when no member would keep org.delete; grant it to another member first.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          userId: { type: 'string', description: 'Person userId from org_member_list.' },
          role: {
            type: 'string',
            enum: [...MEMBER_ROLES],
            description: 'Preset applied as the exact capability set.',
          },
          capabilities: {
            type: 'array',
            items: { type: 'string' },
            description: 'Full replacement; unknown names are refused.',
          },
        },
        required: ['userId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = memberUpdateSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.memberUpdate(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_member_remove', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Destructive: remove a person from the org. Requires confirm=true. Removes every unit membership (a unit they lead promotes a deputy automatically), unassigns open cards, cleans thread membership and deletes the membership record. Sessions are revoked only when this was their last org (logins are account-wide); the actor stays as 'departed', history preserved. While consequences remain (open cards, agents they own, escalation steps targeting them) the server refuses unless acknowledge=true; the refusal lists exactly what is affected: read it, then retry with acknowledge=true. Last-owner guard: removing the only member with org.delete is refused regardless of acknowledge; grant org.delete to another member first. Does not delete an agent (use the agents tools). Irreversible without a new invitation.`,
      operations: ['write'],
      sideEffect: 'destructive',
      input: {
        type: 'object',
        properties: {
          userId: { type: 'string', description: 'Person userId from org_member_list.' },
          confirm: {
            type: 'boolean',
            description: 'Must be true; the server refuses false or omitted.',
          },
        },
        required: ['userId', 'confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = memberRemoveSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          await deps.admin.memberRemove(deps.resolveScope(), parsed.data);
          return { ok: true, userId: parsed.data.userId };
        }),
    }),
  ];
}
