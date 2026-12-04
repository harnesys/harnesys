import {
  AddonPermissionViewSchema,
  AssigneeKindSchema,
  IssuePrioritySchema,
} from '@harnesys/contracts';
import type { EventDedup } from '@harnesys/sdk';
import { z } from 'zod';
import { IssueChangeKindSchema, IssueRunOutcomeKindSchema } from '../issue/issue-events.port.ts';

export interface HostEventDefinition {
  name: string;
  version: number;
  payload: z.ZodType;
  title?: string;
  description?: string;
  dedup?: EventDedup;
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

function appEvent(name: string): HostEventDefinition {
  return { name, version: 1, payload: accountEventPayload, dedup: { fields: ['appId'] } };
}

function accountEvent(name: string): HostEventDefinition {
  return { name, version: 1, payload: accountEventPayload, dedup: { fields: ['accountId'] } };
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

const addonProgressPayload = z.object({
  orgId: z.string(),
  addonId: z.string(),
  token: z.string(),
  value: z.unknown(),
});

const addonUpdateAvailablePayload = z.object({
  type: z.literal('addon.update_available'),
  orgId: z.string(),
  addonId: z.string(),
  at: z.string(),
  currentVersion: z.string(),
  availableVersion: z.string(),
});

const addonConsentRequiredPayload = z.object({
  type: z.literal('addon.consent_required'),
  orgId: z.string(),
  addonId: z.string(),
  at: z.string(),
  currentVersion: z.string(),
  pendingVersion: z.string(),
  addedPermissions: z.array(AddonPermissionViewSchema),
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
  assigneeActorId: z.string().nullable(),
  assigneeKind: AssigneeKindSchema,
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
  outcome: IssueRunOutcomeKindSchema.nullable().optional(),
  message: z.string().nullable().optional(),
  code: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  settledAt: z.string().nullable().optional(),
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

function runEvent(name: string, payload: z.ZodType): HostEventDefinition {
  return { name, version: 1, payload, dedup: { fields: ['runId'] } };
}

function approvalEvent(name: string): HostEventDefinition {
  return {
    name,
    version: 1,
    payload: approvalEventPayload,
    dedup: { fields: ['approvalId', 'status'] },
  };
}

export const HOST_EVENT_CATALOG: readonly HostEventDefinition[] = [
  {
    name: 'platform:threads:created',
    version: 1,
    payload: threadCreatedPayload,
    dedup: { fields: ['threadId'] },
  },
  runEvent('platform:runs:started', runStartedPayload),
  runEvent('platform:runs:finished', runFinishedPayload),
  runEvent('platform:runs:failed', runFailedPayload),
  runEvent('platform:runs:parked', runParkedPayload),
  runEvent('platform:runs:cleared', runClearedPayload),
  appEvent('platform:apps:created'),
  appEvent('platform:apps:updated'),
  appEvent('platform:apps:deleted'),
  accountEvent('platform:accounts:connected'),
  accountEvent('platform:accounts:updated'),
  accountEvent('platform:accounts:status-changed'),
  accountEvent('platform:accounts:removed'),
  {
    name: 'platform:addons:state-changed',
    version: 1,
    payload: addonStateChangedPayload,
    dedup: { fields: ['addonId'] },
  },
  {
    name: 'platform:addons:progress',
    version: 1,
    payload: addonProgressPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:addons:update-available',
    version: 1,
    payload: addonUpdateAvailablePayload,
    dedup: { fields: ['addonId', 'availableVersion'] },
  },
  {
    name: 'platform:addons:consent-required',
    version: 1,
    payload: addonConsentRequiredPayload,
    dedup: { fields: ['addonId', 'pendingVersion'] },
  },
  {
    name: 'platform:config:changed',
    version: 1,
    payload: addonConfigChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:permissions:changed',
    version: 1,
    payload: addonPermissionsChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:dashboards:changed',
    version: 1,
    payload: dashboardsChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:issues:changed',
    version: 1,
    payload: issueChangedPayload,
    dedup: { fields: ['issueId', 'change', 'issue.updatedAt'] },
  },
  {
    name: 'platform:issues:deleted',
    version: 1,
    payload: issueDeletedPayload,
    dedup: { fields: ['issueId'] },
  },
  {
    name: 'platform:issues:execution-settled',
    version: 1,
    payload: issueExecutionSettledPayload,
    dedup: { fields: ['issueId', 'runId'] },
  },
  approvalEvent('platform:approvals:requested'),
  approvalEvent('platform:approvals:decided'),
  approvalEvent('platform:approvals:cancelled'),
  {
    name: 'platform:sources:changed',
    version: 1,
    title: 'Source changed',
    description:
      'Registry change of a source (kind "registry"), or a file change inside a locally materialized source root (kind "fs" with fileKind "create" | "change" | "delete" and changedPath relative to the source root). Subscribe with filters like { "kind": "fs", "changedPath": { "glob": "runs/*/manifest.json" } } to wake on specific files.',
    payload: sourceChangedPayload,
    dedup: { byOccurrence: true },
  },
];

export function hostEventDefinition(name: string): HostEventDefinition | undefined {
  return HOST_EVENT_CATALOG.find((entry) => entry.name === name);
}
