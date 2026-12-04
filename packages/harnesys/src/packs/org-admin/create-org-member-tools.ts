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
      description: `${ROOT_TRUST} List people (not agent actors) with userId, login, name, color, capabilities, updatedAt and the derived role preset owner|admin|operator|viewer|custom. The userId is the target for org_member_update and org_member_remove; unit membership tools take actor ids instead. Reading does not expose secrets or sessions.`,
      operations: ['read'],
      sideEffect: 'read',
      input: { type: 'object', properties: {} },
      execute: async () => runGuard(async () => await deps.admin.memberList(deps.resolveScope())),
    }),
    tool('org_member_update', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Replace one person's whole access set by userId. Provide exactly one of role or capabilities: role=owner|admin|operator|viewer applies the exact preset set; capabilities is the full replacement array of known capability strings (unknown names are refused). Role and capabilities are alternatives, never combined. Returns userId, capabilities and the derived role. The last-owner guard refuses a change that would leave no member with org.delete: grant org.delete to another member first. Read back with org_member_list. This never changes units, boards or approvals.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          userId: { type: 'string', description: 'Person userId from org_member_list.' },
          role: {
            type: 'string',
            enum: [...MEMBER_ROLES],
            description: 'Role preset; mutually exclusive with capabilities.',
          },
          capabilities: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Full replacement capability set; mutually exclusive with role. Unknown names are refused.',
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
      description: `${ROOT_TRUST} Destructive: remove a person from the org by userId. Requires confirm=true. Removes every unit membership (a unit they lead promotes a deputy automatically), unassigns open cards and cleans thread membership; the membership record is deleted so a new invitation is required. Sessions are revoked only when this was their last org (logins are account-wide, not per-org); the actor stays as 'departed' and history is preserved. If the removal still has consequences (open cards, agents they own, escalation steps targeting them), the server refuses unless you pass acknowledge=true, and the refusal text lists exactly what will be affected: read it, then retry with acknowledge=true to proceed. The last-owner guard refuses removing the only member with org.delete regardless of acknowledge: grant org.delete to another member first. This does not delete an agent; use the agents pack for that. Irreversible without a new invitation.`,
      operations: ['write'],
      sideEffect: 'destructive',
      input: {
        type: 'object',
        properties: {
          userId: { type: 'string', description: 'Person userId from org_member_list.' },
          confirm: {
            type: 'boolean',
            description: 'Must be true. The server refuses false or omitted confirmation.',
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
