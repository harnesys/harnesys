import type { Logger } from '@harnesys/brix';
import type { NodeIdentityStore } from '../../domain/fleet/node-identity-store.port.ts';
import { PendingRunEventPort } from '../../domain/fleet/pending-run-event.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import type { WorkerContentHandler } from '../content/worker-content.handler.ts';
import { teardownOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import type { ResumeAskContext } from './worker-ask-resume.ts';
import {
  isApprovalResumeCommand,
  isNodeRemovedCommand,
  isOrgDeletedCommand,
  isRunPlaceCommand,
  isSourceAttachCommand,
  isSourceCancelCommand,
  isSourceMaterializeCommand,
  isSourceOperationHeartbeatCommand,
  isSourceRefreshCommand,
  isSourceRelocateCommand,
  isSourceRemoveCommand,
  isSourceRepoStateCommand,
  isSourceSwitchBranchCommand,
  isSourceWorktreeCreateCommand,
  isSourceWorktreeRemoveCommand,
  isWorkAskResumeCommand,
  isWorkCancelCommand,
  isWorkScriptCancelCommand,
  isWorkScriptRunCommand,
} from './worker-dialer.guards.ts';
import type { WorkerMaterializeDeps } from './worker-dialer.materialize.ts';
import {
  runSourceAttach,
  runSourceCancel,
  runSourceMaterialize,
} from './worker-dialer.materialize.ts';
import { placeWorkerRun } from './worker-dialer.place-run.ts';
import { runSourceRefresh } from './worker-dialer.refresh.ts';
import type { DialerSession } from './worker-dialer.session.ts';
import { persistRunEventBatch } from './worker-dialer.sync.ts';
import { isHttpProxyCommand, sendWorkerProxyResult } from './worker-dialer.util.ts';
import {
  runSourceRelocate,
  runSourceRemove,
  runSourceRepoState,
  runSourceSwitchBranch,
  runSourceWorktreeCreate,
  runSourceWorktreeRemove,
  type WorkerWorktreeDeps,
} from './worker-dialer.worktree.ts';
import type { WorkerScriptRunRegistry } from './worker-script-runner.ts';
import type { WorkerWorkExecutor } from './worker-work-executor.ts';

export interface WorkerCommandInput {
  session: DialerSession;
  log: Logger;
  contentHandler: WorkerContentHandler;
  workExecutor: WorkerWorkExecutor;
  scripts: WorkerScriptRunRegistry;
  pendingEvents: PendingRunEventPort;
  layout: HostFsLayoutPort;
  store: OrgMachineStore;
  identities: NodeIdentityStore;
  onOrgDropped: (orgId: string) => void;
  matDeps: WorkerMaterializeDeps;
  worktreeDeps: WorkerWorktreeDeps;
}

export function handleWorkerCommand(
  input: WorkerCommandInput & { frame: Record<string, unknown> },
): void {
  const { session, frame } = input;
  if (typeof frame.commandId !== 'string') {
    return;
  }
  if (isHttpProxyCommand(frame.command)) {
    void sendWorkerProxyResult(
      session.identity.orgId,
      session.socket,
      frame.command,
      (orgId, raw) => input.contentHandler.handle(orgId, raw),
      (message) => input.log.warn({ err: message }, 'worker content proxy failed'),
    );
    return;
  }
  if (handleWorkCommand(input, frame.command)) {
    return;
  }
  if (handleSourceCommand(input, frame.command)) {
    return;
  }
  if (isNodeRemovedCommand(frame.command) || isOrgDeletedCommand(frame.command)) {
    const orgId = frame.command.orgId;
    void dropLocalOrg({
      orgId,
      store: input.store,
      identities: input.identities,
      layout: input.layout,
      onOrgDropped: input.onOrgDropped,
    }).catch((err: unknown) => {
      input.log.warn({ orgId, err }, 'worker org teardown failed');
    });
  }
}

function handleWorkCommand(input: WorkerCommandInput, command: unknown): boolean {
  if (isRunPlaceCommand(command)) {
    void placeWorkerRun({
      session: input.session,
      envelope: command.envelope,
      log: input.log,
      workExecutor: input.workExecutor,
      pendingEvents: input.pendingEvents,
      layout: input.layout,
    }).catch((err: unknown) => {
      input.log.warn({ err, runId: command.envelope.runId }, 'RUN_PLACE failed');
    });
    return true;
  }
  if (isWorkCancelCommand(command)) {
    input.workExecutor.cancel(command.runId, command.reason);
    return true;
  }
  if (isWorkScriptRunCommand(command)) {
    const sendFrame = (payload: string) => {
      try {
        input.session.socket?.send(payload);
      } catch {
        // ignore: pending events replay after reconnect
      }
    };
    void input.scripts
      .run(command, {
        orgId: input.session.identity.orgId,
        nodeId: input.session.identity.nodeId,
        sendFrame,
      })
      .catch((err: unknown) => {
        input.log.warn({ err, scriptId: command.scriptId }, 'WORK_SCRIPT_RUN failed');
      });
    return true;
  }
  if (isWorkScriptCancelCommand(command)) {
    input.scripts.cancel(input.session.identity.orgId, command.scriptId, command.reason);
    return true;
  }
  if (isWorkAskResumeCommand(command)) {
    void input.workExecutor.resumeAsk(command, resumeCtxOf(input)).catch((err: unknown) => {
      input.log.warn({ err, runId: command.runId }, 'WORK_ASK_RESUME failed');
    });
    return true;
  }
  if (isApprovalResumeCommand(command)) {
    void input.workExecutor.resumeApproval(command, resumeCtxOf(input)).catch((err: unknown) => {
      input.log.warn({ err, runId: command.runId }, 'APPROVAL_RESUME failed');
    });
    return true;
  }
  return false;
}

function handleSourceCommand(input: WorkerCommandInput, command: unknown): boolean {
  if (isSourceMaterializeCommand(command)) {
    void runSourceMaterialize(input.matDeps, input.session, command).catch((err: unknown) => {
      input.log.warn({ err, command: command.type }, 'SOURCE_MATERIALIZE failed');
    });
    return true;
  }
  if (isSourceAttachCommand(command)) {
    void runSourceAttach(input.matDeps, input.session, command).catch((err: unknown) => {
      input.log.warn({ err, command: command.type }, 'SOURCE_ATTACH failed');
    });
    return true;
  }
  if (isSourceRefreshCommand(command)) {
    void runSourceRefresh(input.matDeps, input.session, command).catch((err: unknown) => {
      input.log.warn({ err, command: command.type }, 'SOURCE_REFRESH failed');
    });
    return true;
  }
  if (isSourceWorktreeCreateCommand(command)) {
    void runSourceWorktreeCreate(input.worktreeDeps, input.session, command);
    return true;
  }
  if (isSourceWorktreeRemoveCommand(command)) {
    void runSourceWorktreeRemove(input.worktreeDeps, input.session, command);
    return true;
  }
  if (isSourceSwitchBranchCommand(command)) {
    void runSourceSwitchBranch(input.worktreeDeps, input.session, command);
    return true;
  }
  if (isSourceRepoStateCommand(command)) {
    void runSourceRepoState(input.worktreeDeps, input.session, command);
    return true;
  }
  if (isSourceRemoveCommand(command)) {
    void runSourceRemove(input.worktreeDeps, input.session, command);
    return true;
  }
  if (isSourceRelocateCommand(command)) {
    void runSourceRelocate(input.worktreeDeps, input.session, command);
    return true;
  }
  if (isSourceCancelCommand(command)) {
    runSourceCancel(input.matDeps, input.session, command);
    return true;
  }
  if (isSourceOperationHeartbeatCommand(command)) {
    return true;
  }
  return false;
}

function resumeCtxOf(input: {
  session: DialerSession;
  pendingEvents: PendingRunEventPort;
}): ResumeAskContext {
  return {
    identity: input.session.identity,
    sendFrame: (payload) => {
      try {
        input.session.socket?.send(payload);
      } catch {
        // ignore
      }
    },
    persistEvents: (runId, leaseEpoch, events) => {
      void persistRunEventBatch({
        pending: input.pendingEvents,
        orgId: input.session.identity.orgId,
        runId,
        leaseEpoch,
        attribution: null,
        events,
      });
    },
  };
}

async function dropLocalOrg(input: {
  orgId: string;
  store: OrgMachineStore;
  identities: NodeIdentityStore;
  layout: HostFsLayoutPort;
  onOrgDropped: (orgId: string) => void;
}): Promise<void> {
  input.onOrgDropped(input.orgId);
  await teardownOrgSqlite(input.layout, input.orgId, () => {
    if (input.store.get(input.orgId)) {
      input.store.remove(input.orgId);
    }
    input.identities.remove(input.orgId);
    input.layout.removeOrgDir(input.orgId);
    input.layout.removeOrgDataDir(input.orgId);
  });
}
