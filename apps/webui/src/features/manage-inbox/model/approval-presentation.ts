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
