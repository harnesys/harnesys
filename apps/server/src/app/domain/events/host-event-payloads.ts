import {
  AddonPermissionViewSchema,
  AssigneeKindSchema,
  FeedChangedReasonSchema,
  IssuePrioritySchema,
  IssueVerdictSchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { IssueChangeKindSchema, IssueRunOutcomeKindSchema } from '../issue/issue-events.port.ts';

export const threadCreatedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  title: z.string(),
  kind: z.string(),
  agentId: z.string(),
  createdAt: z.string(),
});

export const runStartedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  agentId: z.string(),
  trigger: z.object({ kind: z.string(), id: z.string() }),
});

export const runFinishedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  status: z.enum(['completed', 'cancelled']),
  reason: z.string().optional(),
});

export const runFailedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  message: z.string(),
  at: z.string(),
});

export const runParkedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  source: z.string(),
});

export const runClearedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
});

export const accountEventPayload = z.object({
  type: z.string(),
  orgId: z.string(),
  appId: z.string().nullable(),
  accountId: z.string().nullable(),
  kind: z.string(),
  status: z.string().nullable(),
});

export const addonStateChangedPayload = z.object({
  type: z.literal('addon.state_changed'),
  orgId: z.string(),
  addonId: z.string(),
  at: z.string(),
  state: z.enum(['stopped', 'running', 'failed', 'quarantined']),
  lastError: z.string().nullable().optional(),
});

export const addonConfigChangedPayload = z.object({
  orgId: z.string(),
  addonId: z.string(),
  keys: z.array(z.string()),
});

export const addonProgressPayload = z.object({
  orgId: z.string(),
  addonId: z.string(),
  token: z.string(),
  value: z.unknown(),
});

export const addonUpdateAvailablePayload = z.object({
  type: z.literal('addon.update_available'),
  orgId: z.string(),
  addonId: z.string(),
  at: z.string(),
  currentVersion: z.string(),
  availableVersion: z.string(),
});

export const addonConsentRequiredPayload = z.object({
  type: z.literal('addon.consent_required'),
  orgId: z.string(),
  addonId: z.string(),
  at: z.string(),
  currentVersion: z.string(),
  pendingVersion: z.string(),
  addedPermissions: z.array(AddonPermissionViewSchema),
});

export const dashboardsChangedPayload = z.object({
  dashboardId: z.string(),
  reason: z.string(),
});

export const feedsChangedPayload = z.object({
  orgId: z.string(),
  reason: FeedChangedReasonSchema,
  feedId: z.string().nullable().default(null),
  entryId: z.string().nullable().default(null),
});

export const issueChangedIssuePayload = z.object({
  id: z.string(),
  title: z.string(),
  statusKey: z.string(),
  priority: IssuePrioritySchema,
  assigneeAgentId: z.string().nullable(),
  assigneeActorId: z.string().nullable(),
  assigneeKind: AssigneeKindSchema,
  labels: z.array(z.string()),
  closedAt: z.string().nullable(),
  updatedAt: z.string(),
  sourceId: z.string().nullable(),
});

export const issueChangedPayload = z.object({
  orgId: z.string(),
  issueId: z.string(),
  boardId: z.string(),
  change: IssueChangeKindSchema,
  issue: issueChangedIssuePayload,
  comment: z.object({ id: z.string(), text: z.string() }).nullable(),
});

export const issueDeletedPayload = z.object({
  orgId: z.string(),
  issueId: z.string(),
  boardId: z.string(),
});

export const issueExecutionSettledPayload = z.object({
  orgId: z.string(),
  issueId: z.string(),
  runId: z.string(),
  agentId: z.string(),
  outcome: IssueRunOutcomeKindSchema.nullable().optional(),
  verdict: IssueVerdictSchema.nullable().optional(),
  message: z.string().nullable().optional(),
  code: z.string().nullable().optional(),
  report: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  settledAt: z.string().nullable().optional(),
  budgetExhaustion: z.object({ message: z.string() }).nullable(),
});

export const approvalEventPayload = z.object({
  orgId: z.string(),
  approvalId: z.string(),
  runId: z.string(),
  agentId: z.string(),
  threadId: z.string().nullable(),
  kind: z.string(),
  question: z.string(),
  status: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const sourceChangedPayload = z.object({
  orgId: z.string(),
  sourceId: z.string(),
  kind: z.enum(['fs', 'git', 'registry']),
  fileKind: z.enum(['change', 'create', 'delete']).nullable(),
  changedPath: z.string().nullable(),
});

export const addonPermissionsChangedPayload = z.object({
  orgId: z.string(),
  addonId: z.string(),
  grants: z.array(
    z.object({ id: z.string(), scope: z.record(z.string(), z.unknown()).optional() }),
  ),
  revoked: z.array(z.string()),
});
