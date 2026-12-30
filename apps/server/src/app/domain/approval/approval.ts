import type {
  ActorKind,
  ApprovalBudget,
  ApprovalDecisionScope,
  ApprovalKind,
  ApprovalOption,
  ApprovalStatus,
  ApprovalSurface,
} from '@harnesys/contracts';
import { APPROVAL_DECISION_TTL_MS } from '@harnesys/contracts';
import type { AgentChangeDiff, CapabilityDelta } from 'harnesys';

export {
  APPROVAL_DECISION_TTL_MS,
  isRunScopedApprovalKind,
  RUN_SCOPED_APPROVAL_KINDS,
} from '@harnesys/contracts';

export function approvalExpiredNote(): string {
  const minutes = Math.round(APPROVAL_DECISION_TTL_MS / 60_000);
  return `No decision after ${minutes} minutes, so this request was denied automatically. The run continues without it; ask the owner to grant the permission if the work still needs it.`;
}

export const APPROVAL_LIST_DEFAULT_LIMIT = 50;
export const APPROVAL_LIST_MAX_LIMIT = 500;

export interface ActingActor {
  kind: ActorKind;
  refId: string;
}

export type ApprovalResumeState = 'pending' | 'decided' | 'applied';

export interface ApprovalResumePlan {
  decision: 'approve' | 'approve_once' | 'deny' | 'close';
  extend?: number;
  scope?: ApprovalDecisionScope;
}

export interface ApprovalFileContext {
  host: string;
  canonicalPath: string;
  requestedPath: string;
  action: 'read' | 'edit';
  runtime: 'host' | 'container';
}

export interface AgentChangeApprovalContext {
  changeId: string;
  diff: AgentChangeDiff;
  capabilityDelta: CapabilityDelta;
  reason: string;
  requestedBy: { agentId: string; name: string };
  expiresAt: string;
}

export interface ApprovalContext {
  source: string;
  ops?: string[];
  tool?: { name: string; inputPreview?: string; command?: string; truncated?: boolean };
  note?: string;
  override?: { ops: string[] };
  budget?: ApprovalBudget;
  file?: ApprovalFileContext;
  network?: { host: string };
  change?: AgentChangeApprovalContext;
  delegated?: {
    agentId: string;
    name: string;
  };
  resume?: ApprovalResumePlan;
}

export interface ApprovalRecord {
  id: string;
  runId: string;
  agentId: string;
  threadId: string | null;
  interruptId: string;
  kind: ApprovalKind;
  question: string;
  options: ApprovalOption[];
  context: ApprovalContext;
  status: ApprovalStatus;
  targetActorId: string | null;
  decidedBy: string | null;
  decidedByActorId: string | null;
  decidedAt: string | null;
  decisionSeq: number;
  resumeState: ApprovalResumeState;
  createdAt: string;
  archivedAt: string | null;
}

export interface ApprovalRequestInput {
  runId: string;
  agentId: string;
  threadId: string | null;
  interruptId: string;
  kind: ApprovalKind;
  question: string;
  options: ApprovalOption[];
  context: ApprovalContext;
  targetActorId: string | null;
}

export type ApprovalRequestDraft = Omit<ApprovalRequestInput, 'targetActorId'> & {
  targetActorId?: string | null;
};

export interface ApprovalListCursor {
  createdAt: string;
  id: string;
}

export interface ApprovalResumeCursor {
  decidedAt: string;
  id: string;
}

export interface ApprovalListFilter {
  status?: ApprovalStatus;
  statuses?: readonly ApprovalStatus[];
  limit?: number;
  before?: ApprovalListCursor;
  createdBefore?: string;
  /** true: only archived rows; false/undefined: only active rows unless includeArchived is true. */
  archived?: boolean;
  /** true: include archived rows when archived is not explicitly set. */
  includeArchived?: boolean;
}

export interface ApprovalDecideInput {
  approvalId: string;
  decision: ApprovalOption;
  surface: ApprovalSurface;
  decidedByActorId: string | null;
  note?: string;
  resume?: ApprovalResumePlan;
}

export type { ApprovalKind, ApprovalOption, ApprovalStatus, ApprovalSurface };
