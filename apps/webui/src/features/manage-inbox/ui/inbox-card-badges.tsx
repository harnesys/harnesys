import type { ApprovalKind, ApprovalStatus } from '@harnesys/contracts';
import { APPROVAL_DECISION_TTL_MS } from '@harnesys/contracts';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangleIcon, ClockIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  deciderLabel,
  type InboxApprovalRecord,
  kindLabel,
  statusLabel,
  statusTone,
} from '@/entities/approval';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { StatusDot } from '@/shared/ui/status-dot';
import { InboxFieldChip } from './inbox-field-chip';

const APPROVAL_KIND_TONE: Record<ApprovalKind, { strip: string; chip: string; text: string }> = {
  tool: {
    strip: 'border-l-status-info',
    chip: 'bg-status-info/15',
    text: 'text-status-info',
  },
  file_access: { strip: 'border-l-status-ok', chip: 'bg-status-ok/15', text: 'text-status-ok' },
  spend: { strip: 'border-l-status-warn', chip: 'bg-status-warn/15', text: 'text-status-warn' },
  memory: {
    strip: 'border-l-status-violet',
    chip: 'bg-status-violet/15',
    text: 'text-status-violet',
  },
  question: { strip: 'border-l-live', chip: 'bg-live/15', text: 'text-live' },
  agent_change: {
    strip: 'border-l-status-violet',
    chip: 'bg-status-violet/15',
    text: 'text-status-violet',
  },
};

export function approvalDetailBlockClassName(kind: ApprovalKind): string {
  return cn(
    'flex min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5',
    APPROVAL_KIND_TONE[kind].chip,
  );
}

export function approvalKindIconClassName(kind: ApprovalKind): string {
  return cn(APPROVAL_KIND_TONE[kind].chip, APPROVAL_KIND_TONE[kind].text);
}

export function approvalCardClassName(kind: ApprovalKind, pending: boolean): string {
  return cn(
    'flex flex-col gap-3 rounded-lg border border-l-2 bg-card p-4 pl-5 transition-opacity',
    APPROVAL_KIND_TONE[kind].strip,
    !pending && 'opacity-70 hover:opacity-100',
  );
}

interface ApprovalKindBadgeProps {
  kind: ApprovalKind;
  icon: LucideIcon;
  label?: string;
}

export function ApprovalKindBadge({ kind, icon: Icon, label }: ApprovalKindBadgeProps) {
  const tone = APPROVAL_KIND_TONE[kind];
  return (
    <Badge variant="secondary" className={cn('border-transparent', tone.chip, tone.text)}>
      <Icon data-icon="inline-start" />
      {label ?? kindLabel(kind)}
    </Badge>
  );
}

export function AgeBadge({ createdAt }: { createdAt: string }) {
  const timeZone = useOrgTimeZone();
  return (
    <Badge variant="secondary" className="ml-auto gap-1.5">
      <StatusDot tone="wait" />
      {formatDayTime(createdAt, timeZone)}
    </Badge>
  );
}

export function ApprovalTargetLine({ approval }: { approval: InboxApprovalRecord }) {
  if (!approval.target) {
    return null;
  }
  return (
    <div className="w-fit">
      <InboxFieldChip
        label="Target"
        value={approval.target.displayName}
        className={APPROVAL_KIND_TONE[approval.kind].chip}
        labelClassName={APPROVAL_KIND_TONE[approval.kind].text}
      />
    </div>
  );
}

export function ApprovalFooter({ approval }: { approval: InboxApprovalRecord }) {
  const timeZone = useOrgTimeZone();
  return (
    <p className="border-t pt-3 text-muted-foreground text-xs">
      via {deciderLabel(approval)}
      {approval.decidedAt ? ` · ${formatDayTime(approval.decidedAt, timeZone)}` : ''}
    </p>
  );
}

export function StatusBadge({ status }: { status: ApprovalStatus }) {
  return (
    <Badge variant="outline" className="ml-auto gap-1.5">
      <StatusDot tone={statusTone(status)} />
      {statusLabel(status)}
    </Badge>
  );
}

export function StaleWarning() {
  return (
    <div className="flex items-start gap-2 text-[12px] text-status-warn leading-relaxed">
      <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>Ask is over an hour old — action may be stale</span>
    </div>
  );
}

export function DecisionDeadline({ createdAt }: { createdAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remainingMs = Date.parse(createdAt) + APPROVAL_DECISION_TTL_MS - now;
  return (
    <div className="flex items-start gap-2 text-[12px] text-muted-foreground leading-relaxed">
      <ClockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        {remainingMs <= 0
          ? 'Deadline passed — this request is denied automatically and the run continues without it'
          : `Denied automatically in ${formatCountdown(remainingMs)} — the run continues without it`}
      </span>
    </div>
  );
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
