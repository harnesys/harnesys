import {
  CreateEscalationPolicyBodySchema,
  EscalationEventKindSchema,
  ListEscalationEventsQuerySchema,
  UpdateEscalationPolicyBodySchema,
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

const ESCALATION_EVENTS = EscalationEventKindSchema.options;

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
        'Discriminated by kind: subject-lead; assignee; assignee-department-lead; department-lead + departmentId; lead-chain + optional departmentId; org-role + role owner|admin; department-members + departmentId; actor + actorId.',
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
        'notify fans out; assign needs exactly one active actor; set_status + statusKey moves the issue. approval.pending allows notify only.',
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

export function createOrgEscalationTools(deps: CreateOrgAdminToolsParams): ToolDefinition[] {
  return [
    tool('org_escalation_policy_list', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} List org-level and unit-level escalation policies with id, name, event, departmentId, enabled, effectiveFrom and every step. Reading also claims the one-time seed marker and creates any missing default org policies, so the first read can add defaults. Read the owning unit and chain before changing a unit policy.`,
      operations: ['read'],
      sideEffect: 'read',
      input: { type: 'object', properties: {} },
      execute: async () =>
        runGuard(async () => await deps.admin.escalationPolicyList(deps.resolveScope())),
    }),
    tool('org_escalation_policy_create', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Create one escalation policy for one event in one scope. Scope is the org (departmentId omitted or null) or exactly one unit. A second policy for the same event and scope is refused: edit the existing one. steps has 1-10 entries, each { afterMinutes, target, action }; targets resolve at fire time, assign needs one actor, notify fans out (cap 50), approval.pending is notify-only, and invalid target/action pairs are refused. effectiveFrom is set to now, so existing subjects are never backfilled. departmentId and event are immutable afterwards.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Human-readable policy name.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Unit id for a unit policy; omit or null for the org policy.',
          },
          event: {
            type: 'string',
            enum: ESCALATION_EVENTS,
            description: 'One event per policy and scope.',
          },
          enabled: { type: 'boolean', description: 'Defaults to true.' },
          steps: {
            type: 'array',
            items: STEP_SCHEMA,
            description: 'Ordered steps, at most 10.',
          },
        },
        required: ['name', 'event', 'steps'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = CreateEscalationPolicyBodySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.escalationPolicyCreate(deps.resolveScope(), parsed.data);
        }),
    }),
    tool('org_escalation_policy_update', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Edit one policy by policyId: name, enabled and/or the full steps array. departmentId and event are immutable; delete and recreate to change scope or event. Any step edit or enabled=true resets effectiveFrom to now, so in-flight subjects restart at their next anchor and old subjects are never backfilled. enabled=false pauses without deleting. Use org_escalation_policy_preview after editing to check resolved targets.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          policyId: { type: 'string', description: 'Policy id from org_escalation_policy_list.' },
          name: { type: 'string' },
          enabled: { type: 'boolean' },
          steps: {
            type: 'array',
            items: STEP_SCHEMA,
            description: 'Full replacement step list, at most 10.',
          },
        },
        required: ['policyId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = UpdateEscalationPolicyBodySchema.extend({
            policyId: z.string().uuid(),
          }).safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          const { policyId, ...body } = parsed.data;
          return await deps.admin.escalationPolicyUpdate(deps.resolveScope(), policyId, body);
        }),
    }),
    tool('org_escalation_policy_delete', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Destructive: delete one policy by policyId. Requires confirm=true. Deletes the policy and its escalation history claims; a deleted default is not recreated, so the org loses that fallback until a new policy is created. Prefer enabled=false when the owner may want the org fallback later.`,
      operations: ['write'],
      sideEffect: 'destructive',
      input: {
        type: 'object',
        properties: {
          policyId: { type: 'string', description: 'Policy id from org_escalation_policy_list.' },
          confirm: {
            type: 'boolean',
            description: 'Must be true. The server refuses false or omitted confirmation.',
          },
        },
        required: ['policyId', 'confirm'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = policyDeleteSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          await deps.admin.escalationPolicyDelete(deps.resolveScope(), parsed.data);
          return { ok: true, policyId: parsed.data.policyId };
        }),
    }),
    tool('org_escalation_policy_preview', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Read-only preview of one policy by policyId. Resolves every step target against the current directory and returns { step, targets, status, reason } per step, plus the subject when issueId is passed. status is resolved, unresolved or subject-required: assignee, assignee-department-lead, subject-lead and lead-chain without a unit need a real issue. Omit issueId to see static targets and which ones need a subject; pass an issueId to resolve those targets against that issue and its board, assignee and owning unit. approval.pending policies reject issueId. Unresolved targets are reported with a reason, not hidden. Use before enabling a policy or after changing owners, units or members.`,
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          policyId: { type: 'string', description: 'Policy id from org_escalation_policy_list.' },
          issueId: {
            type: 'string',
            description:
              'Optional issue id. Resolves assignee and subject-dependent targets against that issue; refused for approval.pending policies.',
          },
        },
        required: ['policyId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = policyPreviewSchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.escalationPolicyPreview(
            deps.resolveScope(),
            parsed.data.policyId,
            parsed.data.issueId,
          );
        }),
    }),
    tool('org_escalation_events', {
      group: ORG_ADMIN_GROUP,
      description: `${ROOT_TRUST} Read the escalation audit trail for one subject: subjectKind issue|approval, subjectId, optional limit (1-200, default 100). Returns newest claims with policy, step position, anchor, state claimed|done|skipped|failed, target actor, action, detail and last error. This shows what actually fired; use org_escalation_policy_preview to inspect what a policy would resolve now.`,
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          subjectKind: { type: 'string', enum: ['issue', 'approval'] },
          subjectId: { type: 'string', description: 'Issue id or approval id.' },
          limit: {
            type: 'integer',
            description: 'Newest claims to return, 1-200 (default 100).',
          },
        },
        required: ['subjectKind', 'subjectId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const parsed = ListEscalationEventsQuerySchema.safeParse(raw ?? {});
          if (!parsed.success) {
            return { error: issuesOf(parsed.error) };
          }
          return await deps.admin.escalationEvents(deps.resolveScope(), parsed.data);
        }),
    }),
  ];
}
