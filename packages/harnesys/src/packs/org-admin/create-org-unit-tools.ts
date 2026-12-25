import {
  AddDepartmentMemberBodySchema,
  CreateDepartmentBodySchema,
  DepartmentChainModeSchema,
  UpdateDepartmentBodySchema,
  UpdateDepartmentMemberBodySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  type CreateOrgAdminToolsParams,
  issuesOf,
  ORG_ADMIN_GROUP,
  ROOT_TRUST,
  runGuard,
} from './shared.ts';

export const ORG_UNIT_ACTIONS = [
  'create',
  'update',
  'delete',
  'chain',
  'member_add',
  'member_update',
  'member_remove',
  'actor_primary_unit_set',
] as const;
export type OrgUnitAction = (typeof ORG_UNIT_ACTIONS)[number];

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

function actionOf(input: unknown): unknown {
  return (input as { action?: unknown } | undefined)?.action;
}

function hasAction(value: unknown): value is OrgUnitAction {
  return typeof value === 'string' && (ORG_UNIT_ACTIONS as readonly unknown[]).includes(value);
}

function isWriteAction(action: unknown): boolean {
  return (
    action === 'create' ||
    action === 'update' ||
    action === 'member_add' ||
    action === 'member_update' ||
    action === 'member_remove' ||
    action === 'actor_primary_unit_set'
  );
}

function operationsForAction(action: unknown): string[] {
  if (action === 'chain') {
    return ['read'];
  }
  if (isWriteAction(action) || action === 'delete') {
    return ['write'];
  }
  return [];
}

function sideEffectForAction(action: unknown): SideEffect {
  if (action === 'delete') {
    return 'destructive';
  }
  if (isWriteAction(action)) {
    return 'write';
  }
  return 'read';
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${ORG_UNIT_ACTIONS.join(', ')}. Use action "create" to create a unit, "update" to patch a unit, "delete" to remove a leaf unit (confirm=true), "chain" to read the reporting chain, "member_add" to add a unit membership, "member_update" to change a membership role or primary flag, "member_remove" to remove one membership, or "actor_primary_unit_set" to set or clear an actor's primary unit. To read one unit use org_directory with action "unit".`;
}

type UnitInput = Record<string, unknown>;

async function executeCreate(deps: CreateOrgAdminToolsParams, input: UnitInput): Promise<unknown> {
  const parsed = CreateDepartmentBodySchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.unitCreate(deps.resolveScope(), parsed.data);
}

async function executeUpdate(deps: CreateOrgAdminToolsParams, input: UnitInput): Promise<unknown> {
  const parsed = updateUnitSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.unitUpdate(deps.resolveScope(), parsed.data);
}

async function executeDelete(deps: CreateOrgAdminToolsParams, input: UnitInput): Promise<unknown> {
  const parsed = deleteUnitSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  await deps.admin.unitDelete(deps.resolveScope(), parsed.data);
  return { ok: true, departmentId: parsed.data.departmentId };
}

async function executeMemberAdd(
  deps: CreateOrgAdminToolsParams,
  input: UnitInput,
): Promise<unknown> {
  const parsed = addUnitMemberSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.unitMemberAdd(deps.resolveScope(), parsed.data);
}

async function executeMemberUpdate(
  deps: CreateOrgAdminToolsParams,
  input: UnitInput,
): Promise<unknown> {
  const parsed = updateUnitMemberSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.unitMemberUpdate(deps.resolveScope(), parsed.data);
}

async function executeMemberRemove(
  deps: CreateOrgAdminToolsParams,
  input: UnitInput,
): Promise<unknown> {
  const parsed = removeUnitMemberSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  await deps.admin.unitMemberRemove(deps.resolveScope(), parsed.data);
  return {
    ok: true,
    departmentId: parsed.data.departmentId,
    actorId: parsed.data.actorId,
  };
}

async function executeChain(deps: CreateOrgAdminToolsParams, input: UnitInput): Promise<unknown> {
  const parsed = unitChainSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.unitChain(deps.resolveScope(), parsed.data);
}

async function executeActorPrimaryUnitSet(
  deps: CreateOrgAdminToolsParams,
  input: UnitInput,
): Promise<unknown> {
  const parsed = actorPrimaryUnitSchema.safeParse(input);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.actorPrimaryUnitSet(deps.resolveScope(), parsed.data);
}

async function executeOrgUnit(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const input = (raw ?? {}) as UnitInput & { action?: unknown };
  const action = input.action;
  if (!hasAction(action)) {
    throw new Error(invalidActionError(action));
  }
  switch (action) {
    case 'create':
      return await executeCreate(deps, input);
    case 'update':
      return await executeUpdate(deps, input);
    case 'delete':
      return await executeDelete(deps, input);
    case 'member_add':
      return await executeMemberAdd(deps, input);
    case 'member_update':
      return await executeMemberUpdate(deps, input);
    case 'member_remove':
      return await executeMemberRemove(deps, input);
    case 'chain':
      return await executeChain(deps, input);
    case 'actor_primary_unit_set':
      return await executeActorPrimaryUnitSet(deps, input);
    default:
      throw new Error(invalidActionError(action));
  }
}

export function createOrgUnitTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_unit', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Manage org units, memberships and primary units by action. action "create": create a unit at the org root or under parentId; leadActorId makes that actor lead in the same call, demoting any existing lead; returns the unit with lead and members; refused with the fix on cycle, depth >20, duplicate name, unknown parent or departed/inactive lead; read the parent first (org_directory with action "unit") unless you just created it. action "update": patch one unit; only supplied fields change; returns the updated unit; parentId moves the unit and unknown parent, cycles or depth >20 are refused; member role or primary flag → action "member_update"; primary unit only → action "actor_primary_unit_set". action "delete": destructive — delete one leaf unit; requires confirm=true after reading the unit and its chain; refused while it has child units (move or delete them first); also removes its memberships and unit-scoped escalation policies and clears it as owning unit on boards, actors stay; irreversible; one membership only → action "member_remove". action "chain": read the reporting chain from one unit — steps (unit, lead, deputy, status active|leaderless|departed-lead|cycle), resolved actor, issues; mode accountable (default: nearest active person lead → active person deputy → parent unit up to the org root; agent leads are skipped, not errors) or any (lead of any kind → active deputy); use before setting a lead, primary unit or board owning unit. action "member_add": add one actor to a unit with role (default member; one lead max, adding a lead demotes the current one in the same transaction) and isPrimary (true = the actor's single primary unit, clears the previous one); returns it with members and lead; departed or inactive actors are refused; resolve the actor id via org_directory. action "member_update": change one existing membership role and/or isPrimary (at least one required); returns the unit; promoting to lead demotes the current lead; demoting a lead promotes the earliest-joined active deputy, else the unit stays leaderless and a structure notice is raised; missing membership → refused with the fix (use action "member_add"). action "member_remove": remove one actor's membership in one unit; reversible, not destructive, so no confirm is required; primary membership removed → the actor has no primary unit, other memberships stay; lead membership removed → lead repair (earliest active deputy promoted, else leaderless + structure notice); repeating on a non-member is a no-op; not person offboarding → org_member action "remove". action "actor_primary_unit_set": set or clear an actor's single primary unit (departmentId null clears); the actor must be active; primary unit drives the team card, unit-lead assignment, approval chain and escalation fallback; adds a member membership when missing; returns { actorId, departmentId }; read names back via org_directory.`,
      operations: ['read', 'write'],
      operationsFor: (input) => operationsForAction(actionOf(input)),
      sideEffect: 'destructive',
      sideEffectFor: (input) => sideEffectForAction(actionOf(input)),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...ORG_UNIT_ACTIONS],
            description:
              'create = add a unit (write); update = patch a unit (write); delete = remove a leaf unit (destructive, requires confirm=true); chain = read a unit reporting chain (read); member_add = add one unit membership (write); member_update = change a membership role or primary flag (write); member_remove = remove one membership (write); actor_primary_unit_set = set or clear an actor primary unit (write).',
          },
          departmentId: {
            type: ['string', 'null'],
            description:
              'Unit id from org_directory. Required as a string for update, delete, chain, member_add, member_update and member_remove; string or null for actor_primary_unit_set (null clears the primary flag); omit for create (use parentId).',
          },
          actorId: {
            type: 'string',
            description:
              'Person or agent actor id from org_directory. Required for member_add, member_update, member_remove and actor_primary_unit_set.',
          },
          name: {
            type: 'string',
            description: 'create/update: Unique unit name in this org.',
          },
          kind: {
            type: 'string',
            enum: ['division', 'department', 'team', 'squad'],
            description: 'create/update: Cosmetic; default department on create.',
          },
          description: {
            type: 'string',
            description: 'create/update: Free-form unit description.',
          },
          parentId: {
            type: ['string', 'null'],
            description:
              'create/update: Parent unit id, or null for a root unit / org root. On update, moves the unit; cycles and depth >20 are refused.',
          },
          leadActorId: {
            type: ['string', 'null'],
            description:
              'create/update: Lead actor id. On create, null or omitted = leaderless. On update, sets the new lead and demotes the previous lead; null demotes the current lead and runs lead repair (earliest active deputy promoted, else the unit stays leaderless and a structure notice is raised). Never changes the lead primary unit.',
          },
          role: {
            type: 'string',
            enum: ['lead', 'deputy', 'member'],
            description:
              'member_add/member_update: Membership role. On member_add default member; one lead max: adding or promoting to lead demotes the current one. On member_update, demoting a lead runs lead repair.',
          },
          isPrimary: {
            type: 'boolean',
            description:
              "member_add/member_update: true = the actor's single primary unit (clears the previous one).",
          },
          mode: {
            type: 'string',
            enum: ['accountable', 'any'],
            description:
              'chain: accountable (default): nearest active person lead → active person deputy → parent unit, up to the org root; agent leads are skipped, not errors. any: lead of any kind → active deputy.',
          },
          confirm: {
            type: 'boolean',
            description: 'delete: Must be true; the server refuses false or omitted.',
          },
        },
        required: ['action'],
      },
      execute: async (raw) => runGuard(() => executeOrgUnit(deps, raw)),
    }),
  ];
}
