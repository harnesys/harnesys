import {
  CreateEscalationPolicyBodySchema,
  EscalationEventKindSchema,
  ListEscalationEventsQuerySchema,
  UpdateEscalationPolicyBodySchema,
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

const ESCALATION_EVENTS = EscalationEventKindSchema.options;

export const ORG_ESCALATION_POLICY_ACTIONS = [
  'list',
  'create',
  'update',
  'delete',
  'preview',
  'events',
] as const;
export type OrgEscalationPolicyAction = (typeof ORG_ESCALATION_POLICY_ACTIONS)[number];

function actionOf(input: unknown): unknown {
  return (input as { action?: unknown } | undefined)?.action;
}

function hasAction(value: unknown): value is OrgEscalationPolicyAction {
  return (
    typeof value === 'string' &&
    (ORG_ESCALATION_POLICY_ACTIONS as readonly unknown[]).includes(value)
  );
}

function isReadAction(action: unknown): boolean {
  return action === 'list' || action === 'preview' || action === 'events';
}

function isWriteAction(action: unknown): boolean {
  return action === 'create' || action === 'update' || action === 'delete';
}

function operationsForAction(action: unknown): string[] {
  if (isReadAction(action)) {
    return ['read'];
  }
  if (isWriteAction(action)) {
    return ['write'];
  }
  return [];
}

function sideEffectForAction(action: unknown): SideEffect {
  if (action === 'delete') {
    return 'destructive';
  }
  if (action === 'create' || action === 'update') {
    return 'write';
  }
  return 'read';
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${ORG_ESCALATION_POLICY_ACTIONS.join(', ')}. Use action "list" to read org and unit escalation policies, "create" to add one policy for one event and scope, "update" to edit a policy name/enabled/statuses/steps, "delete" to remove one policy (confirm=true), "preview" to resolve step targets against the current directory, or "events" to read the escalation audit trail for one subject.`;
}

const STEP_SCHEMA = {
  type: 'object',
  properties: {
    afterMinutes: {
      type: 'integer',
      description:
        'Offset from the event anchor. Negative only for issue.overdue (minutes before the due date).',
    },
    target: {
      type: 'object',
      description:
        'Extra fields per kind: department-lead and department-members → departmentId; lead-chain → optional departmentId; org-role → role; actor → actorId.',
      properties: {
        kind: {
          type: 'string',
          enum: [
            'subject-lead',
            'assignee',
            'assignee-department-lead',
            'department-lead',
            'lead-chain',
            'org-role',
            'department-members',
            'actor',
          ],
        },
        departmentId: { type: 'string', description: 'Unit id where the target kind needs one.' },
        role: { type: 'string', enum: ['owner', 'admin'] },
        actorId: { type: 'string' },
      },
      required: ['kind'],
    },
    action: {
      type: 'object',
      description:
        'notify fans out (cap 50); assign needs exactly one active actor; set_status + statusKey moves the issue; approval.pending allows notify only.',
      properties: {
        kind: { type: 'string', enum: ['notify', 'assign', 'set_status'] },
        statusKey: { type: 'string' },
      },
      required: ['kind'],
    },
  },
  required: ['afterMinutes', 'target', 'action'],
};

const policyIdSchema = z.object({ policyId: z.string().uuid() });

const policyPreviewSchema = policyIdSchema.extend({ issueId: z.string().uuid().optional() });

const policyDeleteSchema = policyIdSchema.extend({ confirm: z.boolean() });

async function createPolicy(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const parsed = CreateEscalationPolicyBodySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.escalationPolicyCreate(deps.resolveScope(), parsed.data);
}

const IMMUTABLE_POLICY_UPDATE_FIELDS = ['event', 'departmentId', 'boardId'] as const;

function immutablePolicyUpdateError(raw: unknown): string | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const present = IMMUTABLE_POLICY_UPDATE_FIELDS.filter((field) => record[field] !== undefined);
  if (present.length === 0) {
    return null;
  }
  return `${present.join(', ')} cannot be changed by org_escalation_policy action "update": event and scope are immutable; delete the policy and recreate it with the new event or scope`;
}

async function updatePolicy(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const immutable = immutablePolicyUpdateError(raw);
  if (immutable !== null) {
    return { error: immutable };
  }
  const record =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const { action: _action, ...body } = record;
  const parsed = UpdateEscalationPolicyBodySchema.extend({
    policyId: z.string().uuid(),
  }).safeParse(body);
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  const { policyId, ...update } = parsed.data;
  return await deps.admin.escalationPolicyUpdate(deps.resolveScope(), policyId, update);
}

async function deletePolicy(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const parsed = policyDeleteSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  await deps.admin.escalationPolicyDelete(deps.resolveScope(), parsed.data);
  return { ok: true, policyId: parsed.data.policyId };
}

async function previewPolicy(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const parsed = policyPreviewSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.escalationPolicyPreview(
    deps.resolveScope(),
    parsed.data.policyId,
    parsed.data.issueId,
  );
}

async function listEvents(deps: CreateOrgAdminToolsParams, raw: unknown): Promise<unknown> {
  const parsed = ListEscalationEventsQuerySchema.safeParse(raw ?? {});
  if (!parsed.success) {
    return { error: issuesOf(parsed.error) };
  }
  return await deps.admin.escalationEvents(deps.resolveScope(), parsed.data);
}

async function executeEscalationPolicy(
  deps: CreateOrgAdminToolsParams,
  raw: unknown,
): Promise<unknown> {
  const action = actionOf(raw);
  if (!hasAction(action)) {
    throw new Error(invalidActionError(action));
  }
  switch (action) {
    case 'list':
      return await deps.admin.escalationPolicyList(deps.resolveScope());
    case 'create':
      return await createPolicy(deps, raw);
    case 'update':
      return await updatePolicy(deps, raw);
    case 'delete':
      return await deletePolicy(deps, raw);
    case 'preview':
      return await previewPolicy(deps, raw);
    case 'events':
      return await listEvents(deps, raw);
  }
}

export function createOrgEscalationTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_escalation_policy', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Manage org-level and unit-level escalation policies and read their audit trail by action. action "list": list policies with id, name, event, departmentId, enabled, effectiveFrom and every step; reading also claims the one-time seed marker and creates any missing default org policies, so the first read can add defaults, and you should read the owning unit and chain before changing a unit policy. action "create": create one policy for one event in one scope — the org or exactly one unit; a second policy for the same event and scope is refused (edit the existing one), targets resolve at fire time, effectiveFrom = now so existing subjects are never backfilled, departmentId and event are immutable, and statuses is only for issue.status_aged: the non-empty set of board status keys this watchdog covers. action "update": edit name, enabled, statuses and/or the full steps array (1-10); departmentId and event are immutable (delete and recreate to change them), statuses is only for issue.status_aged (non-empty, duplicate-free status keys; rejected for other events; policies in the same scope must not overlap), any step edit or enabled=true resets effectiveFrom to now (in-flight subjects restart at their next anchor, old subjects are never backfilled), enabled=false pauses without deleting; verify resolved targets with org_escalation_policy action "preview". action "delete": destructive — delete one policy and its escalation history claims; requires confirm=true; a deleted default is not recreated so the org loses that fallback until a new policy is created (prefer enabled=false if the owner may want the fallback later). action "preview": read-only — resolve every step target against the current directory and return { step, targets, status, reason } per step plus the subject when issueId is passed; status resolved|unresolved|subject-required, assignee, assignee-department-lead, subject-lead and lead-chain without a unit need a real issue; unresolved targets carry a reason, never hidden; use before enabling a policy or after changing owners, units or members. action "events": escalation audit trail of one subject — newest claims with policy, step position, anchor, state claimed|done|skipped|failed, target actor, action, detail and last error; what actually fired (for what a policy would resolve now use action "preview").`,
      operations: ['read', 'write'],
      operationsFor: (input) => operationsForAction(actionOf(input)),
      sideEffect: 'destructive',
      sideEffectFor: (input) => sideEffectForAction(actionOf(input)),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...ORG_ESCALATION_POLICY_ACTIONS],
            description:
              'list = read policies (also seeds defaults); create = add one policy for one event and scope; update = edit a policy; delete = remove a policy (destructive, requires confirm=true); preview = resolve step targets; events = read the escalation audit trail for one subject.',
          },
          policyId: {
            type: 'string',
            description:
              'update/delete/preview: Policy id from org_escalation_policy action "list".',
          },
          name: {
            type: 'string',
            description: 'create/update: Policy name.',
          },
          departmentId: {
            type: ['string', 'null'],
            description:
              'create only: Unit id; omit or null = org policy; rejected on update because scope is immutable.',
          },
          event: {
            type: 'string',
            enum: ESCALATION_EVENTS,
            description:
              'create only: One event per policy and scope; rejected on update because event is immutable.',
          },
          statuses: {
            type: 'array',
            items: { type: 'string' },
            description:
              'create/update (issue.status_aged only): non-empty, duplicate-free status keys this watchdog covers (e.g. ["blocked","review"]). Rejected for every other event. issue.status_aged policies in the same scope must not overlap on a status key; the nearer scope (unit before org) wins. On update it replaces the covered set.',
          },
          enabled: {
            type: 'boolean',
            description: 'create/update: Default true on create; false pauses without deleting.',
          },
          steps: {
            type: 'array',
            items: STEP_SCHEMA,
            description:
              'create/update: Ordered steps, 1-10 on create; update is a full replacement.',
          },
          confirm: {
            type: 'boolean',
            description: 'delete: Must be true; the server refuses false or omitted.',
          },
          issueId: {
            type: 'string',
            description:
              "preview: Omit: static targets, showing which need a subject. Pass: resolves them against that issue's board, assignee and owning unit. Rejected for approval.pending policies.",
          },
          subjectKind: {
            type: 'string',
            enum: ['issue', 'approval'],
            description: 'events: Subject kind.',
          },
          subjectId: {
            type: 'string',
            description: 'events: Issue id or approval id.',
          },
          limit: {
            type: 'integer',
            description: 'events: Newest claims to return, 1-200 (default 100).',
          },
        },
        required: ['action'],
      },
      execute: async (raw) => runGuard(() => executeEscalationPolicy(deps, raw)),
    }),
  ];
}
