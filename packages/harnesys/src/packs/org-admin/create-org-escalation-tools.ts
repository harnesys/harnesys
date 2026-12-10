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
      description: `${ROOT_TRUST} Create one policy for one event in one scope: the org or exactly one unit. A second policy for the same event and scope is refused: edit the existing one. Targets resolve at fire time. effectiveFrom = now, so existing subjects are never backfilled. departmentId and event are immutable. statuses is only for issue.status_aged: the non-empty set of board status keys this watchdog covers.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Policy name.' },
          departmentId: {
            oneOf: [{ type: 'string' }, { type: 'null' }],
            description: 'Unit id; omit or null = org policy.',
          },
          event: {
            type: 'string',
            enum: ESCALATION_EVENTS,
            description: 'One event per policy and scope.',
          },
          statuses: {
            type: 'array',
            items: { type: 'string' },
            description:
              'issue.status_aged only: non-empty, duplicate-free status keys this watchdog covers (e.g. ["blocked","review"]). Rejected for every other event. issue.status_aged policies in the same scope must not overlap on a status key; the nearer scope (unit before org) wins.',
          },
          enabled: { type: 'boolean', description: 'Default true.' },
          steps: {
            type: 'array',
            items: STEP_SCHEMA,
            description: 'Ordered, 1-10.',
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
      description: `${ROOT_TRUST} Edit a policy: name, enabled, statuses and/or the full steps array. departmentId and event are immutable; delete and recreate to change them. statuses is only for issue.status_aged policies (non-empty, duplicate-free status keys the watchdog covers; rejected for other events; policies in the same scope must not overlap). Any step edit or enabled=true resets effectiveFrom to now: in-flight subjects restart at their next anchor, old subjects are never backfilled. enabled=false pauses without deleting. Verify resolved targets with org_escalation_policy_preview.`,
      operations: ['write'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          policyId: { type: 'string', description: 'Policy id from org_escalation_policy_list.' },
          name: { type: 'string' },
          statuses: {
            type: 'array',
            items: { type: 'string' },
            description:
              'issue.status_aged only: replaces the covered status set (non-empty, duplicate-free). Rejected for other events. Policies in the same scope must not overlap on a status key; the nearer scope (unit before org) wins.',
          },
          enabled: { type: 'boolean' },
          steps: {
            type: 'array',
            items: STEP_SCHEMA,
            description: 'Full replacement, 1-10.',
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
      description: `${ROOT_TRUST} Destructive: delete one policy and its escalation history claims. Requires confirm=true. A deleted default is not recreated: the org loses that fallback until a new policy is created. Prefer enabled=false if the owner may want the fallback later.`,
      operations: ['write'],
      sideEffect: 'destructive',
      input: {
        type: 'object',
        properties: {
          policyId: { type: 'string', description: 'Policy id from org_escalation_policy_list.' },
          confirm: {
            type: 'boolean',
            description: 'Must be true; the server refuses false or omitted.',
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
      description: `${ROOT_TRUST} Read-only: resolves every step target against the current directory; returns { step, targets, status, reason } per step, plus the subject when issueId is passed. status resolved|unresolved|subject-required; assignee, assignee-department-lead, subject-lead and lead-chain without a unit need a real issue. Unresolved targets carry a reason, never hidden. Use before enabling a policy or after changing owners, units or members.`,
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          policyId: { type: 'string', description: 'Policy id from org_escalation_policy_list.' },
          issueId: {
            type: 'string',
            description:
              "Omit: static targets, showing which need a subject. Pass: resolves them against that issue's board, assignee and owning unit. Rejected for approval.pending policies.",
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
      description: `${ROOT_TRUST} Escalation audit trail of one subject: newest claims with policy, step position, anchor, state claimed|done|skipped|failed, target actor, action, detail and last error. What actually fired; for what a policy would resolve now use org_escalation_policy_preview.`,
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
