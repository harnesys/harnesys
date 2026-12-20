import { createHash } from 'node:crypto';

export const WORKFLOW_SCRIPT_EVENT_TYPE = 'workflow.script.event';
export const WORKFLOW_SCRIPT_SHELLS = ['bash', 'zsh', 'sh', 'powershell'] as const;
export type WorkflowScriptShell = (typeof WORKFLOW_SCRIPT_SHELLS)[number];

export interface WorkflowScriptRunRequest {
  scriptId: string;
  command: string;
  args?: string[];
  shell?: WorkflowScriptShell;
  cwd: string;
  env?: Record<string, string>;
  stdin?: string;
  timeoutMs?: number;
  captureLimitChars?: number;
}

export interface WorkerScriptRunResult {
  scriptId: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  aborted: boolean;
  spawnError?: string;
}

export interface WorkflowScriptEventPayload {
  type: typeof WORKFLOW_SCRIPT_EVENT_TYPE;
  scriptId: string;
  seq: number;
  phase: 'started' | 'stdout' | 'stderr' | 'completed';
  at: string;
  chunk?: string;
  result?: WorkerScriptRunResult;
}

/** Stable UUID used as the synthetic RUN_EVENT stream id for script events. */
export function workflowScriptRunIdOf(scriptId: string): string {
  const h = createHash('sha256').update(`workflow-script:${scriptId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function parseWorkflowScriptEventPayload(
  value: unknown,
): WorkflowScriptEventPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  if (rec.type !== WORKFLOW_SCRIPT_EVENT_TYPE) {
    return null;
  }
  if (
    typeof rec.scriptId !== 'string' ||
    !rec.scriptId ||
    typeof rec.seq !== 'number' ||
    !Number.isInteger(rec.seq) ||
    rec.seq < 1 ||
    typeof rec.at !== 'string'
  ) {
    return null;
  }
  const phase = rec.phase;
  if (phase !== 'started' && phase !== 'stdout' && phase !== 'stderr' && phase !== 'completed') {
    return null;
  }
  const payload: WorkflowScriptEventPayload = {
    type: WORKFLOW_SCRIPT_EVENT_TYPE,
    scriptId: rec.scriptId,
    seq: rec.seq,
    phase,
    at: rec.at,
  };
  if (typeof rec.chunk === 'string') {
    payload.chunk = rec.chunk;
  }
  if (phase === 'completed') {
    const result = parseWorkerScriptRunResult(rec.result);
    if (result === null) {
      return null;
    }
    payload.result = result;
  }
  return payload;
}

export function parseWorkerScriptRunResult(value: unknown): WorkerScriptRunResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  if (
    typeof rec.scriptId !== 'string' ||
    (rec.exitCode !== null && typeof rec.exitCode !== 'number') ||
    typeof rec.stdout !== 'string' ||
    typeof rec.stderr !== 'string' ||
    typeof rec.durationMs !== 'number' ||
    typeof rec.timedOut !== 'boolean' ||
    typeof rec.aborted !== 'boolean'
  ) {
    return null;
  }
  return {
    scriptId: rec.scriptId,
    exitCode: rec.exitCode,
    stdout: rec.stdout,
    stderr: rec.stderr,
    durationMs: rec.durationMs,
    timedOut: rec.timedOut,
    aborted: rec.aborted,
    ...(typeof rec.spawnError === 'string' ? { spawnError: rec.spawnError } : {}),
  };
}

export type WorkflowScriptEventListener = (input: {
  orgId: string;
  nodeId: string;
  event: WorkflowScriptEventPayload;
}) => void;

export interface WorkflowScriptStartInput {
  orgId: string;
  nodeId: string;
  request: WorkflowScriptRunRequest;
}

export interface WorkflowScriptCancelInput {
  orgId: string;
  nodeId: string;
  scriptId: string;
  reason?: string;
}

export interface WorkflowScriptRecordInput {
  orgId: string;
  nodeId: string;
  events: readonly unknown[];
}

export interface WorkflowScriptRecordResult {
  scriptId: string | null;
  accepted: number;
  lastSeq: number;
}

export abstract class WorkflowScriptRunPort {
  abstract start(input: WorkflowScriptStartInput): Promise<void>;
  abstract cancel(input: WorkflowScriptCancelInput): Promise<void>;
  abstract record(input: WorkflowScriptRecordInput): Promise<WorkflowScriptRecordResult>;
  abstract result(orgId: string, scriptId: string): Promise<WorkerScriptRunResult | null>;
  abstract events(orgId: string, scriptId: string): Promise<WorkflowScriptEventPayload[]>;
  abstract waitForResult(
    orgId: string,
    scriptId: string,
    opts?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<WorkerScriptRunResult | null>;
  abstract subscribe(listener: WorkflowScriptEventListener): () => void;
}
