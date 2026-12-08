import type {
  ActorKind,
  ApprovalBudget,
  ApprovalDecisionScope,
  ApprovalKind,
  ApprovalOption,
  ApprovalStatus,
  ApprovalSurface,
} from '@harnesys/contracts';
import type { AgentChangeDiff, CapabilityDelta } from 'harnesys';

export const APPROVAL_LIST_DEFAULT_LIMIT = 50;
export const APPROVAL_LIST_MAX_LIMIT = 500;

export const RUN_SCOPED_APPROVAL_KINDS: ReadonlySet<ApprovalKind> = new Set([
  'tool',
  'spend',
  'memory',
  'question',
  'file_access',
]);

export function isRunScopedApprovalKind(kind: ApprovalKind): boolean {
  return RUN_SCOPED_APPROVAL_KINDS.has(kind);
}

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
  change?: AgentChangeApprovalContext;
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
