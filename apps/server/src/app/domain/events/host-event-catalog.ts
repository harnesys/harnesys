import { IssuePrioritySchema } from '@harnesys/contracts';
import { z } from 'zod';
import { IssueChangeKindSchema } from '../issue/issue-events.port.ts';

export interface HostEventDefinition {
  name: string;
  version: number;
  payload: z.ZodType;
}

const threadCreatedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  title: z.string(),
  kind: z.string(),
  agentId: z.string(),
  createdAt: z.string(),
});

const runStartedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  agentId: z.string(),
  trigger: z.object({ kind: z.string(), id: z.string() }),
});

const runFinishedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  status: z.enum(['completed', 'cancelled']),
});

const runFailedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  message: z.string(),
  at: z.string(),
});

const runParkedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
  source: z.string(),
});

const runClearedPayload = z.object({
  orgId: z.string(),
  threadId: z.string(),
  runId: z.string(),
});

const accountEventPayload = z.object({
  type: z.string(),
  orgId: z.string(),
  appId: z.string().nullable(),
  accountId: z.string().nullable(),
  kind: z.string(),
  status: z.string().nullable(),
});

function accountEvent(name: string): HostEventDefinition {
  return { name, version: 1, payload: accountEventPayload };
}

const addonStateChangedPayload = z.object({
  type: z.literal('addon.state_changed'),
  orgId: z.string(),
  addonId: z.string(),
  at: z.string(),
  state: z.enum(['stopped', 'running', 'failed', 'quarantined']),
  lastError: z.string().nullable().optional(),
});

const addonConfigChangedPayload = z.object({
  orgId: z.string(),
  addonId: z.string(),
  keys: z.array(z.string()),
});

const dashboardsChangedPayload = z.object({
  dashboardId: z.string(),
  reason: z.string(),
});

const issueChangedIssuePayload = z.object({
  id: z.string(),
  title: z.string(),
  statusKey: z.string(),
  priority: IssuePrioritySchema,
  assigneeAgentId: z.string().nullable(),
  labels: z.array(z.string()),
  closedAt: z.string().nullable(),
  updatedAt: z.string(),
  sourceId: z.string().nullable(),
});

const issueChangedPayload = z.object({
  orgId: z.string(),
  issueId: z.string(),
  boardId: z.string(),
  change: IssueChangeKindSchema,
  issue: issueChangedIssuePayload,
  comment: z.object({ id: z.string(), text: z.string() }).nullable(),
});

const issueDeletedPayload = z.object({
  orgId: z.string(),
  issueId: z.string(),
  boardId: z.string(),
});

const issueExecutionSettledPayload = z.object({
  orgId: z.string(),
  issueId: z.string(),
  runId: z.string(),
  agentId: z.string(),
  budgetExhaustion: z.object({ message: z.string() }).nullable(),
});

const approvalEventPayload = z.object({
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

const sourceChangedPayload = z.object({
  orgId: z.string(),
  sourceId: z.string(),
  kind: z.enum(['fs', 'git', 'registry']),
  fileKind: z.enum(['change', 'create', 'delete']).nullable(),
  changedPath: z.string().nullable(),
});

const addonPermissionsChangedPayload = z.object({
  orgId: z.string(),
  addonId: z.string(),
  grants: z.array(
    z.object({ id: z.string(), scope: z.record(z.string(), z.unknown()).optional() }),
  ),
  revoked: z.array(z.string()),
});

export const HOST_EVENT_CATALOG: readonly HostEventDefinition[] = [
  { name: 'thread.created', version: 1, payload: threadCreatedPayload },
  { name: 'run.started', version: 1, payload: runStartedPayload },
  { name: 'run.finished', version: 1, payload: runFinishedPayload },
  { name: 'run.failed', version: 1, payload: runFailedPayload },
  { name: 'run.parked', version: 1, payload: runParkedPayload },
  { name: 'run.cleared', version: 1, payload: runClearedPayload },
  accountEvent('app.created'),
  accountEvent('app.updated'),
  accountEvent('app.deleted'),
  accountEvent('account.connected'),
  accountEvent('account.updated'),
  accountEvent('account.status_changed'),
  accountEvent('account.removed'),
  { name: 'addon.state_changed', version: 1, payload: addonStateChangedPayload },
  { name: 'config.changed', version: 1, payload: addonConfigChangedPayload },
  { name: 'permissions.changed', version: 1, payload: addonPermissionsChangedPayload },
  { name: 'dashboards.changed', version: 1, payload: dashboardsChangedPayload },
  { name: 'issue.changed', version: 1, payload: issueChangedPayload },
  { name: 'issue.deleted', version: 1, payload: issueDeletedPayload },
  { name: 'issue.execution_settled', version: 1, payload: issueExecutionSettledPayload },
  { name: 'approval.requested', version: 1, payload: approvalEventPayload },
  { name: 'approval.decided', version: 1, payload: approvalEventPayload },
  { name: 'approval.cancelled', version: 1, payload: approvalEventPayload },
  { name: 'source.changed', version: 1, payload: sourceChangedPayload },
];

export function hostEventDefinition(name: string): HostEventDefinition | undefined {
  return HOST_EVENT_CATALOG.find((entry) => entry.name === name);
}
