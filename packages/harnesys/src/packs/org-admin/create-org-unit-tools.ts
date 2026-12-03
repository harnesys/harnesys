import {
  AddDepartmentMemberBodySchema,
  CreateDepartmentBodySchema,
  DepartmentChainModeSchema,
  UpdateDepartmentBodySchema,
  UpdateDepartmentMemberBodySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

const updateUnitSchema = UpdateDepartmentBodySchema.extend({
  departmentId: z.string().uuid(),
});

const deleteUnitSchema = z.object({
  departmentId: z.string().uuid(),
  confirm: z.boolean(),
});

const addUnitMemberSchema = AddDepartmentMemberBodySchema.extend({
  departmentId: z.string().uuid(),
});

const updateUnitMemberSchema = UpdateDepartmentMemberBodySchema.extend({
  departmentId: z.string().uuid(),
  actorId: z.string().uuid(),
}).refine((value) => value.role !== undefined || value.isPrimary !== undefined, {
  message: 'provide role or isPrimary',
});

const removeUnitMemberSchema = z.object({
  departmentId: z.string().uuid(),
  actorId: z.string().uuid(),
});

const unitChainSchema = z.object({
  departmentId: z.string().uuid(),
  mode: DepartmentChainModeSchema.default('accountable'),
});

const actorPrimaryUnitSchema = z.object({
  actorId: z.string().uuid(),
  departmentId: z.string().uuid().nullable(),
});

export function createOrgUnitTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_unit_create', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Create a unit (division, department, team or squad; kind is cosmetic) at the org root or under parentId. name must be unique in the org. Optional leadActorId creates that actor's lead membership in one step; an existing lead is demoted. Returns the created unit with lead and members. A cycle, depth beyond 20, duplicate name, unknown parent or departed/inactive lead is refused with the fix. Read the parent first with org_directory/org_unit_get when you did not just create it.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Unique unit name in this org.' },
          kind: {
            type: 'string',
            enum: ['division', 'department', 'team', 'squad'],
            description: 'Cosmetic unit kind; defaults to department.',
          },
          description: { type: 'string', description: 'Optional free-form description.' },
          parentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Parent unit id from org_directory, or null for a root unit.',
          },
          leadActorId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description:
              'Actor id from org_directory to make the unit lead; null or omitted leaves it leaderless.',
          },
        },
        required: ['name'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = CreateDepartmentBodySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.unitCreate(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_unit_update', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Patch one unit by departmentId: name, kind, description, parentId or leadActorId. leadActorId sets the lead and demotes the previous lead; leadActorId=null demotes the current lead and runs lead repair: the earliest active deputy is promoted when one exists, otherwise the unit stays leaderless and a structure notice is raised. It never sets the lead's primary unit. parentId moves the unit and walks the tree: cycles and depth beyond 20 are refused. Only supplied fields change. Returns the updated unit. To change a member role or primary flag use org_unit_member_update; to change only the primary unit use org_actor_primary_unit_set.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Unit id from org_directory.' },
          name: { type: 'string', description: 'New unique name in this org.' },
          kind: {
            type: 'string',
            enum: ['division', 'department', 'team', 'squad'],
          },
          description: { type: 'string' },
          parentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'New parent unit id, or null to move the unit to the org root.',
          },
          leadActorId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'New lead actor id, or null to clear the lead.',
          },
        },
        required: ['departmentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = updateUnitSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.unitUpdate(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_unit_delete', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Destructive: delete one leaf unit by departmentId. Requires confirm=true after reading the unit and its chain. Refused while the unit has child units; move or delete the children first. Deleting a leaf also removes its memberships and unit-scoped escalation policies and clears owning units on boards; actors stay. Irreversible. Use org_unit_member_remove when you only want to remove one membership.`,
      operations: ['write'],
      sideEffect: 'destructive',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Leaf unit id from org_directory.' },
          confirm: {
            type: 'boolean',
            description: 'Must be true. The server refuses false or omitted confirmation.',
          },
        },
        required: ['departmentId', 'confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = deleteUnitSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          await deps.admin.unitDelete(deps.resolveScope(), parsed.data);
          return { ok: true, departmentId: parsed.data.departmentId };
        }),
    }),
    tool('org_unit_member_add', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Add one actor to a unit by departmentId and actorId. role is lead, deputy or member (default member). At most one lead exists: adding a lead demotes the current lead in the same transaction. isPrimary=true makes this the actor's single primary unit and clears any previous primary. Departed or inactive actors are refused; resolve the actor id with org_directory first. Returns the unit with members and lead.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Target unit id from org_directory.' },
          actorId: {
            type: 'string',
            description: 'Person or agent actor id from org_directory.',
          },
          role: {
            type: 'string',
            enum: ['lead', 'deputy', 'member'],
            description: 'Membership role; defaults to member.',
          },
          isPrimary: {
            type: 'boolean',
            description: 'Make this the actor primary unit (clears the previous one).',
          },
        },
        required: ['departmentId', 'actorId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = addUnitMemberSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.unitMemberAdd(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_unit_member_update', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Change one existing unit membership by departmentId and actorId. Provide role, isPrimary, or both. Promoting to lead demotes the current lead; demoting a lead promotes the earliest-joined active deputy, otherwise the unit stays leaderless and a structure notice is raised. isPrimary=true clears the actor's previous primary. A missing membership is refused with the fix (use org_unit_member_add). Returns the unit.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Unit id from org_directory.' },
          actorId: { type: 'string', description: 'Actor id already a member of the unit.' },
          role: { type: 'string', enum: ['lead', 'deputy', 'member'] },
          isPrimary: { type: 'boolean' },
        },
        required: ['departmentId', 'actorId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = updateUnitMemberSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.unitMemberUpdate(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_unit_member_remove', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Remove one actor's membership row in one unit by departmentId and actorId. Reversible and not destructive, so no confirm is required. If it was the actor's primary unit, the actor is left with no primary unit; other memberships stay. If it was the lead membership, lead repair promotes the earliest active deputy, otherwise leaves the unit leaderless and raises a structure notice. Repeating on a non-member is a no-op. This is not person offboarding: use org_member_remove to remove a person from the org.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Unit id from org_directory.' },
          actorId: { type: 'string', description: 'Actor id to remove from this unit.' },
        },
        required: ['departmentId', 'actorId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = removeUnitMemberSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          await deps.admin.unitMemberRemove(deps.resolveScope(), parsed.data);
          return {
            ok: true,
            departmentId: parsed.data.departmentId,
            actorId: parsed.data.actorId,
          };
        }),
    }),
    tool('org_unit_chain', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Read the reporting chain from one unit by departmentId. mode=accountable (default) resolves the nearest active person lead, then an active person deputy, then the parent unit, up to the org root; agent leads are skipped, not errors. mode=any resolves the lead of any kind, then an active deputy. Returns steps (unit, lead, deputy, status active|leaderless|departed-lead|cycle), the resolved actor and issues. Use before setting a lead, primary unit or board owning unit.`,
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Start unit id from org_directory.' },
          mode: {
            type: 'string',
            enum: ['accountable', 'any'],
            description:
              'accountable = person authority chain (default); any = agent leads allowed.',
          },
        },
        required: ['departmentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = unitChainSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.unitChain(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_actor_primary_unit_set', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Set or clear one actor's single primary unit. departmentId must be an existing unit; the membership is added as member when missing. departmentId=null clears the primary flag and leaves the other memberships unchanged. The actor must be active. Primary unit drives the team card, unit-lead assignment, approval chain and escalation fallback. Returns { actorId, departmentId } and requires a read-back through org_directory for names.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          actorId: { type: 'string', description: 'Person or agent actor id from org_directory.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Unit id to make primary, or null to clear the primary unit.',
          },
        },
        required: ['actorId', 'departmentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = actorPrimaryUnitSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.actorPrimaryUnitSet(deps.resolveScope(), parsed.data);
        }),
    }),
  ];
}
