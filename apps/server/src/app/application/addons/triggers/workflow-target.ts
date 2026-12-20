import { createHash } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { WorkflowRunOrigin, WorkflowRunOriginRef } from '@harnesys/contracts';
import type { TriggerTaskField } from '@harnesys/studio-shared';
import { z } from 'zod';
import { AddonException } from '../../../domain/addons/errors.ts';

/**
 * Workflow trigger target: starts a workflow run on every accepted fire.
 * `workflowVersion` pins a workflow version id (omitted = the active published version).
 * `args` maps workflow input names to JSON values; string values may reference the fire
 * context with `{{payload.path}}`, `{{title}}`, `{{text}}`, `{{fields}}`, `{{runKey}}`, etc.
 */
export const WorkflowTriggerTargetSchema = z
  .object({
    kind: z.literal('workflow'),
    workflowId: z.string().uuid(),
    workflowVersion: z.string().uuid().optional(),
    args: z.record(z.string(), z.unknown()).optional(),
    scripts: z.unknown().optional(),
  })
  .superRefine((target, ctx) => {
    if (target.scripts !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['scripts'],
        message: 'workflow targets do not support scripts: remove scripts or target a thread',
      });
    }
  });

export type WorkflowTriggerTarget = z.infer<typeof WorkflowTriggerTargetSchema>;

export type WorkflowTriggerOrigin = Extract<
  WorkflowRunOrigin,
  'schedule' | 'webhook' | 'event'
>;

export interface WorkflowTriggerFireContext {
  addonId: string;
  triggerId: string;
  instanceId: string;
  label: string;
  runKey: string;
  firedAt: string;
  title?: string;
  text?: string;
  fields?: readonly TriggerTaskField[];
  payload?: unknown;
}

export interface WorkflowTriggerStartInput {
  orgId: string;
  workflowId: string;
  workflowVersion?: string;
  inputs: Record<string, unknown>;
  origin: WorkflowTriggerOrigin;
  originRef: WorkflowRunOriginRef;
  idempotencyKey: string;
  actorUserId?: string | null;
  trigger: WorkflowTriggerFireContext;
}

export interface WorkflowTriggerStartResult {
  runId: string;
}

export interface WorkflowTriggerTargetRef {
  orgId: string;
  workflowId: string;
  workflowVersion?: string;
}

/**
 * Narrow port between trigger firing/validation and the workflow runtime.
 * SR-RUN implements it on top of the workflow start use-case; triggers only
 * validate a stored target and ask for a run. Implementations must scope both
 * calls to the org and enforce workflow access/policy.
 */
export abstract class WorkflowTriggerStartPort {
  abstract assertStartable(ref: WorkflowTriggerTargetRef): Promise<void>;
  abstract start(input: WorkflowTriggerStartInput): Promise<WorkflowTriggerStartResult>;
}

/**
 * Safe default until the workflow runtime adapter is wired (SR-RUN/INT).
 * Rejects workflow targets with an actionable error instead of silently dropping fires.
 */
@Injectable()
export class UnavailableWorkflowTriggerStartAdapter extends WorkflowTriggerStartPort {
  override async assertStartable(_ref: WorkflowTriggerTargetRef): Promise<void> {
    throw new AddonException(
      'invalid_params',
      422,
      'workflow triggers are unavailable: the workflow runtime adapter is not installed',
    );
  }

  override async start(_input: WorkflowTriggerStartInput): Promise<WorkflowTriggerStartResult> {
    throw new AddonException(
      'invalid_params',
      422,
      'workflow triggers are unavailable: the workflow runtime adapter is not installed',
    );
  }
}

const SCHEDULER_ADDON_ID = 'harnesys.scheduler';
const SCHEDULER_TRIGGER_ID = 'scheduler.cron';
const WEBHOOK_ADDON_ID = 'harnesys.webhook';
const WEBHOOK_TRIGGER_ID = 'webhook.http';

export function workflowTriggerOriginOf(
  addonId: string,
  triggerId: string,
): WorkflowTriggerOrigin {
  if (addonId === SCHEDULER_ADDON_ID || triggerId === SCHEDULER_TRIGGER_ID) {
    return 'schedule';
  }
  if (addonId === WEBHOOK_ADDON_ID || triggerId === WEBHOOK_TRIGGER_ID) {
    return 'webhook';
  }
  return 'event';
}

export function workflowTriggerOriginRef(input: {
  addonId: string;
  triggerId: string;
  instanceId: string;
  runKey: string;
  origin: WorkflowTriggerOrigin;
}): WorkflowRunOriginRef {
  return {
    triggerKind: `${input.addonId}.${input.triggerId}`,
    fireId: `${input.instanceId}:${input.runKey}`,
    ...(input.origin === 'schedule' ? { scheduleId: input.instanceId } : {}),
    ...(input.origin === 'webhook' ? { webhookId: input.instanceId } : {}),
  };
}

const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

export function workflowTriggerIdempotencyKey(instanceId: string, runKey: string): string {
  const key = `trigger-fire:${instanceId}:${runKey}`;
  if (key.length <= MAX_IDEMPOTENCY_KEY_LENGTH) {
    return key;
  }
  return `trigger-fire:${createHash('sha256').update(key).digest('hex')}`;
}

const FULL_TEMPLATE = /^\{\{\s*([^{}]+?)\s*\}\}$/;
const TEMPLATE = /\{\{\s*([^{}]+?)\s*\}\}/g;

export function resolveWorkflowInputs(
  args: Record<string, unknown> | undefined,
  context: WorkflowTriggerFireContext,
): Record<string, unknown> {
  if (args === undefined) {
    return {};
  }
  const inputs: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    const resolved = resolveValue(value, context);
    if (resolved !== undefined) {
      inputs[key] = resolved;
    }
  }
  return inputs;
}

function resolveValue(value: unknown, context: WorkflowTriggerFireContext): unknown {
  if (typeof value === 'string') {
    return resolveString(value, context);
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const resolved = resolveValue(item, context);
      return resolved === undefined ? null : resolved;
    });
  }
  if (isPlainObject(value)) {
    const resolved: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      const next = resolveValue(entry, context);
      if (next !== undefined) {
        resolved[key] = next;
      }
    }
    return resolved;
  }
  return value;
}

function resolveString(value: string, context: WorkflowTriggerFireContext): unknown {
  const full = FULL_TEMPLATE.exec(value);
  if (full !== null) {
    return lookupTemplate(full[1] ?? '', context);
  }
  if (!value.includes('{{')) {
    return value;
  }
  return value.replace(TEMPLATE, (_match, rawPath: string) => {
    const resolved = lookupTemplate(rawPath, context);
    if (resolved === undefined || resolved === null) {
      return '';
    }
    return typeof resolved === 'string' ? resolved : JSON.stringify(resolved);
  });
}

function lookupTemplate(path: string, context: WorkflowTriggerFireContext): unknown {
  const trimmed = path.trim();
  if (trimmed === 'payload') {
    return context.payload;
  }
  if (trimmed.startsWith('payload.')) {
    return readPath(context.payload, trimmed.slice('payload.'.length));
  }
  if (trimmed.startsWith('fields.')) {
    return readPath(context.fields, trimmed.slice('fields.'.length));
  }
  switch (trimmed) {
    case 'addonId':
      return context.addonId;
    case 'triggerId':
      return context.triggerId;
    case 'instanceId':
      return context.instanceId;
    case 'label':
      return context.label;
    case 'runKey':
      return context.runKey;
    case 'title':
      return context.title;
    case 'text':
      return context.text;
    case 'fields':
      return context.fields;
    default:
      return undefined;
  }
}

function readPath(root: unknown, path: string): unknown {
  if (path.length === 0) {
    return root;
  }
  let current: unknown = root;
  for (const segment of path.split('.').filter((part) => part.length > 0)) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return undefined;
      }
      current = current[index];
      continue;
    }
    if (!isPlainObject(current)) {
      return undefined;
    }
    if (!Object.hasOwn(current, segment)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
