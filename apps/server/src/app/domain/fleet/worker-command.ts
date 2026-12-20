import type { ApprovalDecisionScope, TaskEnvelope } from '@harnesys/contracts';

export type WorkerCommand =
  | {
      type: 'HTTP_PROXY';
      requestId: string;
      method: string;
      path: string;
      body?: string | null;
      contentType?: string | null;
    }
  | {
      type: 'RUN_PLACE';
      envelope: TaskEnvelope;
    }
  | {
      type: 'WORK_CANCEL';
      runId: string;
      reason?: string;
    }
  | {
      type: 'WORK_SCRIPT_RUN';
      scriptId: string;
      command: string;
      args?: string[];
      shell?: 'bash' | 'zsh' | 'sh' | 'powershell';
      cwd: string;
      env?: Record<string, string>;
      stdin?: string;
      timeoutMs?: number;
      captureLimitChars?: number;
    }
  | {
      type: 'WORK_SCRIPT_CANCEL';
      scriptId: string;
      reason?: string;
    }
  | {
      type: 'WORK_ASK_RESUME';
      runId: string;
      askId: string;
      action: 'respond' | 'reject';
      payload?: unknown;
      note?: string;
      clientEventId?: string;

      threadId?: string;
      relayLastSeq?: number;
      leaseEpoch?: number;
    }
  | {
      type: 'APPROVAL_RESUME';
      approvalId: string;
      runId: string;
      interruptId: string;
      decision: 'approve' | 'approve_once' | 'deny' | 'close';
      extend?: number;
      scope?: ApprovalDecisionScope;
      note?: string;
    }
  | {
      type: 'NODE_DRAIN';
    }
  | {
      type: 'NODE_RESUME';
    }
  | {
      type: 'NODE_REMOVED';
      orgId: string;
    }
  | {
      type: 'ORG_DELETED';
      orgId: string;
    }
  | {
      type: 'SOURCE_MATERIALIZE';
      operationId: string;
      sourceId: string;
      sourceRevision: number;
      projectionRevision: number;
      sourcePath: string;
      destinationPath: string;
      worktreeId?: string;
      branch?: string;
      credential?: string;
      secretName?: string;
    }
  | {
      type: 'SOURCE_ATTACH';
      operationId: string;
      sourceId: string;
      localPath: string;
      pathKey: string;
      layoutVersion: 2;
      branch: string | null;
      baseCommit: string | null;
      revision: number;
    }
  | {
      type: 'SOURCE_REFRESH';
      operationId: string;
      sourceId: string;
      sourceRevision: number;
      projectionRevision: number;
      repoPath: string;
      worktreePath: string;
      worktreeId?: string;
      secretName?: string;
    }
  | {
      type: 'SOURCE_WORKTREE_CREATE';
      operationId: string;
      sourceId: string;
      sourceRevision: number;
      repoPath: string;
      worktreePath: string;
      worktreeId: string;
      branch: string;
      createBranch: boolean;
      from?: string;
    }
  | {
      type: 'SOURCE_WORKTREE_REMOVE';
      operationId: string;
      sourceId: string;
      sourceRevision: number;
      repoPath: string;
      worktreePath: string;
      worktreeId: string;
    }
  | {
      type: 'SOURCE_SWITCH_BRANCH';
      operationId: string;
      repoPath: string;
      worktreePath: string;
      branch: string;
      createFrom?: string;
    }
  | {
      type: 'SOURCE_OPERATION_HEARTBEAT';
      operationId: string;
    }
  | {
      type: 'SOURCE_CANCEL';
      operationId: string;
    }
  | {
      type: 'SOURCE_REPO_STATE';
      operationId: string;
      repoPath: string;
      worktreePath?: string;
    }
  | {
      type: 'SOURCE_REMOVE';
      operationId: string;
      paths: string[];
      deleteFiles: boolean;
    }
  | {
      type: 'SOURCE_RELOCATE';
      operationId: string;
      mode: 'move' | 'adopt';
      oldPath: string;
      newPath: string;
      worktrees: Array<{ id: string; oldPath: string; newPath: string }>;
    };

export type WorkerScriptRunCommand = Extract<WorkerCommand, { type: 'WORK_SCRIPT_RUN' }>;
export type WorkerScriptCancelCommand = Extract<WorkerCommand, { type: 'WORK_SCRIPT_CANCEL' }>;

export function isQueueableCommand(command: WorkerCommand): boolean {
  return (
    command.type === 'RUN_PLACE' ||
    command.type === 'WORK_CANCEL' ||
    command.type === 'WORK_SCRIPT_RUN' ||
    command.type === 'WORK_SCRIPT_CANCEL' ||
    command.type === 'WORK_ASK_RESUME' ||
    command.type === 'APPROVAL_RESUME' ||
    command.type === 'NODE_RESUME' ||
    command.type === 'SOURCE_MATERIALIZE' ||
    command.type === 'SOURCE_ATTACH' ||
    command.type === 'SOURCE_REFRESH' ||
    command.type === 'SOURCE_WORKTREE_CREATE' ||
    command.type === 'SOURCE_WORKTREE_REMOVE' ||
    command.type === 'SOURCE_SWITCH_BRANCH' ||
    command.type === 'SOURCE_OPERATION_HEARTBEAT' ||
    command.type === 'SOURCE_CANCEL' ||
    command.type === 'SOURCE_REPO_STATE' ||
    command.type === 'SOURCE_REMOVE' ||
    command.type === 'SOURCE_RELOCATE'
  );
}
