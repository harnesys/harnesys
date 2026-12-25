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
      description: `${ROOT_TRUST} Create a unit at the org root or under parentId. leadActorId makes that actor lead in the same call, demoting any existing lead. Returns the unit with lead and members. Refused with the fix: cycle, depth >20, duplicate name, unknown parent, departed/inactive lead. Read the parent first (org_directory with action "unit") unless you just created it.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Unique in this org.' },
          kind: {
            type: 'string',
            enum: ['division', 'department', 'team', 'squad'],
            description: 'Cosmetic; default department.',
          },
          description: { type: 'string', description: 'Free-form.' },
          parentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Parent unit id, or null for a root unit.',
          },
          leadActorId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Lead actor id; null or omitted = leaderless.',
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
      description: `${ROOT_TRUST} Patch one unit; only supplied fields change. Returns the updated unit. parentId moves the unit; cycles and depth >20 are refused. Member role or primary flag → org_unit_member_update; primary unit only → org_actor_primary_unit_set.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Unit id from org_directory.' },
          name: { type: 'string', description: 'New name, unique in this org.' },
          kind: {
            type: 'string',
            enum: ['division', 'department', 'team', 'squad'],
          },
          description: { type: 'string' },
          parentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'New parent unit id; null = org root.',
          },
          leadActorId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description:
              "New lead: sets it and demotes the previous lead. null demotes the current lead and runs lead repair (earliest active deputy promoted, else the unit stays leaderless and a structure notice is raised). Never changes the lead's primary unit.",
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
      description: `${ROOT_TRUST} Destructive: delete one leaf unit. Requires confirm=true after reading the unit and its chain. Refused while it has child units; move or delete them first. Also removes its memberships and unit-scoped escalation policies and clears it as owning unit on boards; actors stay. Irreversible. One membership only → org_unit_member_remove.`,
      operations: ['write'],
      sideEffect: 'destructive',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Leaf unit id from org_directory.' },
          confirm: {
            type: 'boolean',
            description: 'Must be true; the server refuses false or omitted.',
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
      description: `${ROOT_TRUST} Add one actor to a unit; returns it with members and lead. Departed or inactive actors are refused; resolve the actor id via org_directory.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Target unit id.' },
          actorId: { type: 'string', description: 'Person or agent actor id.' },
          role: {
            type: 'string',
            enum: ['lead', 'deputy', 'member'],
            description:
              'Default member. One lead max: adding a lead demotes the current one in the same transaction.',
          },
          isPrimary: {
            type: 'boolean',
            description: "true = the actor's single primary unit (clears the previous one).",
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
      description: `${ROOT_TRUST} Change one existing membership; returns the unit. Missing membership → refused with the fix (use org_unit_member_add).`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          departmentId: { type: 'string', description: 'Unit id from org_directory.' },
          actorId: { type: 'string', description: 'Actor already a member of the unit.' },
          role: {
            type: 'string',
            enum: ['lead', 'deputy', 'member'],
            description:
              'Promoting to lead demotes the current lead. Demoting a lead promotes the earliest-joined active deputy, else the unit stays leaderless and a structure notice is raised.',
          },
          isPrimary: {
            type: 'boolean',
            description: "true clears the actor's previous primary unit.",
          },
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
      description: `${ROOT_TRUST} Remove one actor's membership in one unit. Reversible, not destructive, so no confirm is required. Primary membership removed → the actor has no primary unit; other memberships stay. Lead membership removed → lead repair (earliest active deputy promoted, else leaderless + structure notice). Repeating on a non-member is a no-op. Not person offboarding → org_member_remove.`,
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
      description: `${ROOT_TRUST} Read the reporting chain from one unit: steps (unit, lead, deputy, status active|leaderless|departed-lead|cycle), resolved actor, issues. Use before setting a lead, primary unit or board owning unit.`,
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
              'accountable (default): nearest active person lead → active person deputy → parent unit, up to the org root; agent leads are skipped, not errors. any: lead of any kind → active deputy.',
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
      description: `${ROOT_TRUST} Set or clear an actor's single primary unit; the actor must be active. Primary unit drives the team card, unit-lead assignment, approval chain and escalation fallback. Returns { actorId, departmentId }; read names back via org_directory.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          actorId: { type: 'string', description: 'Person or agent actor id.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description:
              'Existing unit id; adds a member membership when missing. null clears the primary flag; other memberships unchanged.',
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
