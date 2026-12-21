import type {
  WorkflowWorkspaceRef,
  WorkflowWorktreePolicy,
  WorkflowWorktreeResult,
  WorkspaceRef,
} from '@harnesys/contracts';
import type { WorkflowRunRecord } from './workflow-run.ts';
import type { WorkflowScriptPlacement } from './workflow-script.port.ts';

export type WorkflowAgentWorkspaceResolution =
  | { ok: true; workspaceRef?: WorkspaceRef }
  | { ok: false; message: string; details?: Record<string, unknown> };

export type WorkflowItemWorktreeOutcome =
  | { ok: true; result: WorkflowWorktreeResult }
  | { ok: false; pending?: boolean; message: string; details?: Record<string, unknown> };

export abstract class WorkflowWorkspaceResolverPort {
  abstract resolveAgentWorkspace(input: {
    orgId: string;
    run: WorkflowRunRecord;
    workspace?: WorkflowWorkspaceRef;
    issueId?: string;
    itemWorktree?: WorkflowWorktreeResult;
  }): Promise<WorkflowAgentWorkspaceResolution>;

  abstract resolvePlacement(input: {
    orgId: string;
    workspace?: WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
    runId: string;
  }): Promise<WorkflowScriptPlacement>;

  abstract ensureItemWorktree(input: {
    orgId: string;
    run: WorkflowRunRecord;
    itemPathKey: string;
    itemKey: string;
    itemIndex?: number;
    workspace: WorkflowWorkspaceRef;
    issueId?: string;
    item?: unknown;
    policy?: WorkflowWorktreePolicy;
  }): Promise<WorkflowItemWorktreeOutcome>;

  abstract findItemWorktree(input: {
    orgId: string;
    runId: string;
    itemPathKey: string;
  }): Promise<WorkflowWorktreeResult | undefined>;

  abstract cleanupItemWorktree(input: {
    orgId: string;
    result: WorkflowWorktreeResult;
    policy: WorkflowWorktreePolicy;
    success: boolean;
  }): Promise<WorkflowWorktreeResult>;
}

export function issueIdOfWorkflowRun(run: WorkflowRunRecord): string | undefined {
  if (run.originRef?.issueId !== undefined) {
    return run.originRef.issueId;
  }
  return issueIdOfWorkflowInputs(run.inputs);
}

export function issueIdOfWorkflowInputs(inputs: unknown): string | undefined {
  if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)) {
    return undefined;
  }
  const issue = (inputs as { issue?: unknown }).issue;
  if (issue === null || typeof issue !== 'object' || Array.isArray(issue)) {
    return undefined;
  }
  const id = (issue as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}
