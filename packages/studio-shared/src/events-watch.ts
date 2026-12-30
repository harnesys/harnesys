import type {
  AgentChangeApprovalContext,
  AutomationItem,
  DashboardDetail,
  DashboardSummary,
  EvalBenchChangeKind,
  NotificationRecord,
  OrgSkill,
  ThreadFileRoot,
  WorkflowDefinition,
  WorkflowHumanTask,
  WorkflowOutcome,
  WorkflowRun,
  WorkflowRunStatus,
  WorkflowTemplate,
  WorkflowVersion,
} from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import type { DeskEvent } from './desk-events.ts';
import type { GitFileStatusMap, GitSourceSummary } from './git.ts';
import type { KnowledgeIndexState } from './knowledge.ts';
import type { ApprovalKind, ApprovalOption, ApprovalStatus, OrgId } from './org-types.ts';
import type { ProjectFileEventKind } from './project-files.ts';
import type { TerminalWatchEvent } from './terminal.ts';

export const SSE_KEEP_ALIVE_MS = 4_000;

export const SSE_STALL_TIMEOUT_MS = SSE_KEEP_ALIVE_MS * 3;

export const PRESENCE_WATCH_TOPIC = 'presence';

export interface EventsWatchPresenceFrame {
  orgId: OrgId;
  onlineActorIds: string[];
  at: string;
}

export interface EventsWatchTerminalFrame {
  orgId: OrgId;
  event: TerminalWatchEvent;
}
export interface EventsWatchDeskFrame {
  orgId: OrgId;
  event: DeskEvent;
}
export interface SourceWatchEvent {
  kind: 'fs' | 'git' | 'registry';
  fileKind?: ProjectFileEventKind;
  changedPath?: string;
}
export interface EventsWatchGitSummaryFrame {
  orgId: OrgId;
  summary: GitSourceSummary;
}
export interface EventsWatchGitFileStatusFrame {
  orgId: OrgId;
  sourceId: string;
  map: GitFileStatusMap;
  stagedPaths: string[];
  unstagedPaths: string[];
}
export interface EventsWatchSourceChangeFrame {
  orgId: OrgId;
  sourceId: string;
  event: SourceWatchEvent;
}
export interface EventsWatchIndexStateFrame {
  orgId: OrgId;
  sourceId: string;
  state: KnowledgeIndexState;
}
export interface EventsWatchSkillsFrame {
  orgId: OrgId;
  kind: 'changed';
  name?: string;
  skills: OrgSkill[];
}

export interface EventsWatchFleetFrame {
  orgId: OrgId;
  type: 'fleet-changed';
}

export interface EventsWatchHostsFrame {
  orgId: OrgId;
  type: 'hosts-changed';
}

export interface EventsWatchHostJobFrame {
  orgId: OrgId;
  hostId: string;
  jobId: string;
  seq: number;
}

export interface EventsWatchAutomationsFrame {
  orgId: OrgId;
  type: 'automations-changed';
  items: AutomationItem[];
  archivedItems: AutomationItem[];
}

export interface EventsWatchDashboardsFrame {
  orgId: OrgId;
  dashboardId: string;
  reason: string;
  dashboard?: DashboardSummary | DashboardDetail;
  widgetId?: string;
  state?: unknown;
}

export interface EventsWatchEvalFrame {
  orgId: OrgId;
  benchId: string;
  kind: EvalBenchChangeKind;
  at: string;
  participantId?: string;
  runId?: string;
  trialId?: string;
}

export interface EventsWatchMemoryFactsFrame {
  orgId: OrgId;
  type: 'memory-facts-changed';
  agentName: string;
  phase: 'progress' | 'done';
  done?: number;
  total?: number;
  failed?: number;
}

export interface EventsWatchReleaseFrame {
  orgId: OrgId;
  type: 'release-available';
  currentVersion: string;
  latestVersion: string;
}

export interface EventsWatchMaterializationFrame {
  orgId: OrgId;
  type: 'materialization-changed';
  sourceId: string;
  hostId: string;
}

export interface EventsWatchApprovalContext {
  source: string;
  ops?: string[];
  tool?: { name: string; inputPreview?: string; command?: string; truncated?: boolean };
  note?: string;
  override?: { ops: string[] };
  file?: {
    host: string;
    canonicalPath: string;
    requestedPath: string;
    action: 'read' | 'edit';
    runtime: 'host' | 'container';
  };
  network?: { host: string };
  change?: AgentChangeApprovalContext;
  delegated?: {
    agentId: string;
    name: string;
  };
}

export interface EventsWatchWorkflowRunsFrame {
  orgId: OrgId;
  type: 'created' | 'updated' | 'settled';
  runId: string;
  workflowId: string;
  workflowName?: string;
  versionNumber?: number;
  status: WorkflowRunStatus;
  outcome?: WorkflowOutcome | null;
  humanTaskId?: string;
  /** Complete public run so clients can update list/detail caches without refetching. */
  run: WorkflowRun;
  /** Complete public human task for human task watch frames. */
  humanTask?: WorkflowHumanTask;
  humanAction?: 'requested' | 'responded' | 'expired' | 'cancelled';
  updatedAt: string;
}

export type EventsWatchWorkflowsFrameAction =
  | 'created'
  | 'updated'
  | 'published'
  | 'archived'
  | 'restored'
  | 'imported'
  | 'instantiated'
  | 'version_saved'
  | 'deleted'
  | 'template_created'
  | 'template_deleted';

export interface EventsWatchWorkflowsFrame {
  orgId: OrgId;
  kind: 'definition' | 'template';
  action: EventsWatchWorkflowsFrameAction;
  workflowId?: string;
  versionId?: string;
  templateId?: string;
  /** Complete public definition for created/updated/published/imported/instantiated/restored/archived mutations. */
  definition?: WorkflowDefinition;
  /** Published/saved public version when the mutation creates or changes a version. */
  version?: WorkflowVersion;
  /** Complete version list when the mutation replaces it (for example import). */
  versions?: WorkflowVersion[];
  /** Complete public template for template mutations. */
  template?: WorkflowTemplate;
  updatedAt: string;
}

export interface EventsWatchApprovalRecord {
  id: string;
  runId: string;
  agentId: string;
  threadId: string | null;
  interruptId: string;
  kind: ApprovalKind;
  question: string;
  options: ApprovalOption[];
  context: EventsWatchApprovalContext;
  status: ApprovalStatus;
  targetActorId: string | null;
  decidedBy: string | null;
  decidedByActorId: string | null;
  decidedAt: string | null;
  decisionSeq: number;
  createdAt: string;
}

export interface EventsWatchApprovalFrame {
  orgId: OrgId;
  type: 'requested' | 'decided' | 'cancelled';
  approval: EventsWatchApprovalRecord;
}

export interface EventsWatchNotificationFrame {
  orgId: OrgId;
  type: 'created';
  notification: NotificationRecord;
}

export type EventsWatchThreadErrorEvent =
  | { type: 'failed'; threadId: string; runId: string; message: string; at: string }
  | { type: 'cleared'; threadId: string; runId: string }
  | { type: 'parked'; threadId: string; runId: string; source: string }
  | { type: 'finished'; threadId: string; runId: string; status: 'completed' | 'cancelled' };

export interface EventsWatchThreadErrorFrame {
  orgId: OrgId;
  event: EventsWatchThreadErrorEvent;
}

export interface EventsWatchThreadEventsFrame {
  orgId: OrgId;
  threadId: string;
  events: SessionEvent[];
}

export interface EventsWatchThreadFilesChangedFrame {
  orgId: OrgId;
  threadId: string;
  roots: ThreadFileRoot[];
}

export interface EventsWatchThreadLogChangedFrame {
  orgId: OrgId;
  threadId: string;
  deletions: Array<{ from: number; to: number }>;
  serverMax: number;
}

export type EventsWatchResyncReason = 'gap' | 'ahead' | 'slow' | 'dropped';

export interface EventsWatchResyncFrame {
  orgId: OrgId;
  latestSeq: number;
  reason: EventsWatchResyncReason;
}
