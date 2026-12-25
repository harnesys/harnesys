import {
  WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
  WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
  WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
  WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
  WorkflowHumanRequestedPayloadSchema,
  WorkflowHumanRespondedPayloadSchema,
  WorkflowRunSettledPayloadSchema,
  WorkflowRunStartedPayloadSchema,
} from '@harnesys/contracts';
import type { EventDedup } from '@harnesys/sdk';
import { z } from 'zod';
import {
  accountEventPayload,
  addonConfigChangedPayload,
  addonConsentRequiredPayload,
  addonPermissionsChangedPayload,
  addonProgressPayload,
  addonStateChangedPayload,
  addonUpdateAvailablePayload,
  approvalEventPayload,
  dashboardsChangedPayload,
  feedsChangedPayload,
  issueChangedPayload,
  issueDeletedPayload,
  issueExecutionSettledPayload,
  runClearedPayload,
  runFailedPayload,
  runFinishedPayload,
  runParkedPayload,
  runStartedPayload,
  sourceChangedPayload,
  threadCreatedPayload,
} from './host-event-payloads.ts';

export interface HostEventDefinition {
  name: string;
  version: number;
  payload: z.ZodType;
  title?: string;
  description?: string;
  dedup?: EventDedup;
}

function appEvent(name: string, title: string): HostEventDefinition {
  return { name, title, version: 1, payload: accountEventPayload, dedup: { fields: ['appId'] } };
}

function accountEvent(name: string, title: string): HostEventDefinition {
  return {
    name,
    title,
    version: 1,
    payload: accountEventPayload,
    dedup: { fields: ['accountId'] },
  };
}

function runEvent(name: string, title: string, payload: z.ZodType): HostEventDefinition {
  return { name, title, version: 1, payload, dedup: { fields: ['runId'] } };
}

function approvalEvent(name: string, title: string): HostEventDefinition {
  return {
    name,
    title,
    version: 1,
    payload: approvalEventPayload,
    dedup: { fields: ['approvalId', 'status'] },
  };
}

export const HOST_EVENT_CATALOG: readonly HostEventDefinition[] = [
  {
    name: 'platform:threads:created',
    title: 'Thread created',
    version: 1,
    payload: threadCreatedPayload,
    dedup: { fields: ['threadId'] },
  },
  runEvent('platform:runs:started', 'Run started', runStartedPayload),
  runEvent('platform:runs:finished', 'Run finished', runFinishedPayload),
  runEvent('platform:runs:failed', 'Run failed', runFailedPayload),
  runEvent('platform:runs:parked', 'Run parked', runParkedPayload),
  runEvent('platform:runs:cleared', 'Run cleared', runClearedPayload),
  appEvent('platform:apps:created', 'App created'),
  appEvent('platform:apps:updated', 'App updated'),
  appEvent('platform:apps:deleted', 'App deleted'),
  accountEvent('platform:accounts:connected', 'Account connected'),
  accountEvent('platform:accounts:updated', 'Account updated'),
  accountEvent('platform:accounts:status-changed', 'Account status changed'),
  accountEvent('platform:accounts:removed', 'Account removed'),
  {
    name: 'platform:addons:state-changed',
    title: 'Add-on state changed',
    version: 1,
    payload: addonStateChangedPayload,
    dedup: { fields: ['addonId'] },
  },
  {
    name: 'platform:addons:progress',
    title: 'Add-on progress',
    version: 1,
    payload: addonProgressPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:addons:update-available',
    title: 'Add-on update available',
    version: 1,
    payload: addonUpdateAvailablePayload,
    dedup: { fields: ['addonId', 'availableVersion'] },
  },
  {
    name: 'platform:addons:consent-required',
    title: 'Add-on consent required',
    version: 1,
    payload: addonConsentRequiredPayload,
    dedup: { fields: ['addonId', 'pendingVersion'] },
  },
  {
    name: 'platform:config:changed',
    title: 'Configuration changed',
    version: 1,
    payload: addonConfigChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:permissions:changed',
    title: 'Permissions changed',
    version: 1,
    payload: addonPermissionsChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:dashboards:changed',
    title: 'Dashboard changed',
    version: 1,
    payload: dashboardsChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:feeds:changed',
    title: 'Feeds changed',
    version: 1,
    payload: feedsChangedPayload,
    dedup: { byOccurrence: true },
  },
  {
    name: 'platform:issues:changed',
    title: 'Issue changed',
    version: 1,
    payload: issueChangedPayload,
    dedup: { fields: ['issueId', 'change', 'issue.updatedAt'] },
  },
  {
    name: 'platform:issues:deleted',
    title: 'Issue deleted',
    version: 1,
    payload: issueDeletedPayload,
    dedup: { fields: ['issueId'] },
  },
  {
    name: 'platform:issues:execution-settled',
    title: 'Issue execution settled',
    version: 1,
    payload: issueExecutionSettledPayload,
    dedup: { fields: ['issueId', 'runId'] },
  },
  approvalEvent('platform:approvals:requested', 'Approval requested'),
  approvalEvent('platform:approvals:decided', 'Approval decided'),
  approvalEvent('platform:approvals:cancelled', 'Approval cancelled'),
  {
    name: WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
    title: 'Workflow run started',
    version: 1,
    payload: WorkflowRunStartedPayloadSchema,
    dedup: { fields: ['runId'] },
  },
  {
    name: WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
    title: 'Workflow run settled',
    version: 1,
    payload: WorkflowRunSettledPayloadSchema,
    dedup: { fields: ['runId'] },
  },
  {
    name: WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
    title: 'Workflow human requested',
    version: 1,
    payload: WorkflowHumanRequestedPayloadSchema,
    dedup: { fields: ['taskId'] },
  },
  {
    name: WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
    title: 'Workflow human responded',
    version: 1,
    payload: WorkflowHumanRespondedPayloadSchema,
    dedup: { fields: ['taskId'] },
  },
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
