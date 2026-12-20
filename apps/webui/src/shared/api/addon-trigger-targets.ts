import type { TriggerScripts, WorkspaceRef } from '@harnesys/contracts';

/** Thread wake target accepted by every trigger kind on the org add-on trigger endpoints. */
export interface AddonTriggerThreadTargetBody {
  kind?: 'thread';
  threadId: string;
  agentId: string;
  modeId?: string;
  workspace?: WorkspaceRef;
  scripts?: TriggerScripts;
}

/** Script-only target: runs the main script as a job without an agent or thread. */
export interface AddonTriggerScriptTargetBody {
  kind: 'script';
  workspace: WorkspaceRef;
  scripts: TriggerScripts;
}

/** Notification delivery target; accepted by kinds the host routes to notification channels. */
export interface AddonTriggerNotifyTargetBody {
  kind: 'notify';
  channel: string;
  recipient: Record<string, string>;
}

/** Workflow run target: starts a workflow with optional pinned version and mapped inputs. */
export interface AddonTriggerWorkflowTargetBody {
  kind: 'workflow';
  workflowId: string;
  workflowVersion?: string;
  args?: Record<string, unknown>;
}
