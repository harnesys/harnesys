import type {
  ApprovalBudget,
  ApprovalBudgetKind,
  ApprovalDecisionScope,
  ApprovalKind,
  ApprovalOption,
} from '@harnesys/contracts';
import {
  BrainIcon,
  CheckIcon,
  CoinsIcon,
  FileIcon,
  type LucideIcon,
  MessageCircleQuestionIcon,
  PlayIcon,
  RepeatIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react';
import { type InboxApprovalRecord, kindLabel } from '@/entities/approval';

const ONE_HOUR_MS = 60 * 60 * 1000;

export const APPROVAL_KIND_ICONS: Record<ApprovalKind, LucideIcon> = {
  tool: WrenchIcon,
  spend: CoinsIcon,
  memory: BrainIcon,
  question: MessageCircleQuestionIcon,
  file_access: FileIcon,
  agent_change: SlidersHorizontalIcon,
};

export function approvalIcon(approval: Pick<InboxApprovalRecord, 'kind' | 'context'>): LucideIcon {
  if (approval.kind === 'tool' && approval.context.tool?.name === 'shell') {
    return TerminalIcon;
  }
  return APPROVAL_KIND_ICONS[approval.kind];
}

export function approvalKindDisplayLabel(
  approval: Pick<InboxApprovalRecord, 'kind' | 'context'>,
): string {
  if (approval.kind === 'tool' && approval.context.tool?.name === 'shell') {
    return 'Shell';
  }
  if (approval.kind !== 'agent_change') {
    return kindLabel(approval.kind);
  }
  const change = approval.context.change;
  const keys = change === undefined ? [] : Object.keys(change.diff);
  if (keys.length === 1 && change?.diff.runMode !== undefined) {
    return 'Thread mode';
  }
  if (keys.length === 1 && change?.diff.workspace !== undefined) {
    return 'Thread workspace';
  }
  return 'Capability change';
}

export function approvalTitle(
  approval: Pick<InboxApprovalRecord, 'kind' | 'question' | 'context'>,
  agentName: string | null,
): string {
  const name = agentName?.trim() || null;
  if (approval.kind === 'agent_change') {
    return agentChangeTitle(approval, name);
  }
  if (approval.kind === 'file_access') {
    const action = approval.context.file?.action === 'edit' ? 'edit' : 'read';
    if (name) {
      return `${name} requests ${action} access`;
    }
    return `${action === 'edit' ? 'Edit' : 'Read'} access requested`;
  }
  if (approval.kind === 'tool') {
    const toolName = approval.context.tool?.name;
    if (toolName === 'shell') {
      return 'Run a shell command';
    }
    if (toolName) {
      return `Use ${toolName}`;
    }
    return approval.question.trim() || 'Tool approval needed';
  }
  if (approval.kind === 'spend') {
    return approval.question.trim() || 'Approve extra budget';
  }
  if (approval.kind === 'memory') {
    return approval.question.trim() || 'Save to memory';
  }
  if (approval.kind === 'question') {
    return approval.question.trim() || 'Question for you';
  }
  return approval.question.trim() || 'Approval needed';
}

function agentChangeTitle(
  approval: Pick<InboxApprovalRecord, 'question' | 'context'>,
  agentName: string | null,
): string {
  const change = approval.context.change;
  if (change === undefined) {
    return approval.question.trim() || 'Agent change requested';
  }
  const diff = change.diff ?? {};
  const keys = Object.keys(diff);
  if (keys.length === 1 && keys[0] === 'runMode') {
    const after = diff.runMode?.after;
    const mode = typeof after === 'string' && after.trim().length > 0 ? after.trim() : null;
    return mode === null ? 'Turn off the thread mode' : `Run this thread in ${mode} mode`;
  }
  if (keys.length === 1 && keys[0] === 'workspace') {
    return 'Move this thread to another workspace';
  }
  const requester = change.requestedBy?.name.trim() || agentName || 'An agent';
  if (agentName === null) {
    return `${requester} requests a setup change`;
  }
  if (requester === agentName) {
    return `${requester} requests changes to its setup`;
  }
  return `${requester} requests changes to ${agentName}`;
}

export function isOldPendingAction(approval: InboxApprovalRecord): boolean {
  if (approval.status !== 'pending') {
    return false;
  }
  if (approval.kind !== 'tool' && approval.kind !== 'spend') {
    return false;
  }
  return Date.now() - Date.parse(approval.createdAt) >= ONE_HOUR_MS;
}

export interface PrimaryDecisionButton {
  option: ApprovalOption;
  scope?: ApprovalDecisionScope;
  label: string;
  icon: LucideIcon;
}

export const PRIMARY_DECISION_BUTTONS: PrimaryDecisionButton[] = [
  { option: 'approve', label: 'Approve', icon: CheckIcon },
  { option: 'approve_once', label: 'Once', icon: PlayIcon },
  { option: 'approve', scope: 'run', label: 'This run', icon: RepeatIcon },
  { option: 'deny', label: 'Deny', icon: XIcon },
];

export function budgetUnit(kind: ApprovalBudgetKind | undefined): string {
  if (kind === 'tokens') {
    return 'tokens';
  }
  if (kind === 'deadline') {
    return 'min';
  }
  return 'steps';
}

export function defaultBudgetAmount(budget: ApprovalBudget | undefined): number {
  if (!budget) {
    return 1;
  }
  if (budget.kind === 'deadline') {
    return Math.max(1, Math.round(budget.defaultExtend / 60000));
  }
  return Math.max(1, budget.defaultExtend);
}

export function extendBudgetAmount(kind: ApprovalBudgetKind, amount: number): number {
  return kind === 'deadline' ? amount * 60000 : Math.floor(amount);
}
