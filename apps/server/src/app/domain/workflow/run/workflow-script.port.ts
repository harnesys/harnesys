import type { WorkflowScriptShell } from '../../fleet/workflow-script-run.port.ts';
import type { WorkflowWorkspaceRef } from '@harnesys/contracts';

export interface WorkflowScriptRunInput {
  orgId: string;
  runId: string;
  stepPathKey: string;
  attempt: number;
  workspace?: WorkflowWorkspaceRef;
  cwd?: string;
  command: string;
  args?: string[];
  shell: WorkflowScriptShell;
  env?: Record<string, string>;
  stdin: string;
  timeoutMs: number;
  signal?: AbortSignal;
  issueId?: string;
  sourceId?: string;
  worktreeId?: string;
}

export type WorkflowScriptRunOutcome =
  | {
      status: 'ok';
      exitCode: number;
      stdout: string;
      stderr: string;
      durationMs: number;
    }
  | {
      status: 'failed';
      exitCode: number | null;
      stdout: string;
      stderr: string;
      durationMs: number;
      message: string;
      details?: Record<string, unknown>;
    }
  | {
      status: 'timeout';
      durationMs: number;
      stdout: string;
      stderr: string;
    }
  | {
      status: 'cancelled';
      durationMs: number;
      reason?: string;
    }
  | {
      status: 'unavailable';
      message: string;
      details?: Record<string, unknown>;
    };

export abstract class WorkflowScriptExecutorPort {
  /** Resolves placement before an attempt/journal row is created. */
  abstract preflight(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
    workspace?: WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
  }): Promise<{ ok: true } | { ok: false; message: string; details?: Record<string, unknown> }>;
  abstract execute(input: WorkflowScriptRunInput): Promise<WorkflowScriptRunOutcome>;
  abstract cancel(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
    scriptRunId?: string;
  }): Promise<void>;
}

export type WorkflowScriptPlacement =
  | { kind: 'local'; cwd: string }
  | { kind: 'remote'; nodeId: string; cwd: string }
  | { kind: 'unavailable'; message: string; details?: Record<string, unknown> };

export abstract class WorkflowScriptPlacementPort {
  abstract resolvePlacement(input: {
    orgId: string;
    workspace?: WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
    runId: string;
  }): Promise<WorkflowScriptPlacement>;
}
