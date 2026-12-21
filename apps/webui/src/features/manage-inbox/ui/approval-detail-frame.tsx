import type { ReactNode } from 'react';
import { AgentAvatar, AgentRecordAvatar, initialsFromName, useAgentStore } from '@/entities/agent';
import {
  deciderLabel,
  type InboxApprovalRecord,
  statusLabel,
  statusTone,
} from '@/entities/approval';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { StatusDot } from '@/shared/ui/status-dot';
import {
  approvalIcon,
  approvalKindDisplayLabel,
  approvalTitle,
} from '../model/approval-presentation';
import { approvalKindIconClassName } from './inbox-card-badges';
import {
  InboxDetailHeader,
  InboxDetailMetaSeparator,
  InboxDetailShell,
  InboxDetailStatus,
} from './inbox-detail-shell';

export function ApprovalDetailFrame({
  approval,
  agentName,
  children,
  footer,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const Icon = approvalIcon(approval);
  const pending = approval.status === 'pending';
  return (
    <InboxDetailShell footer={pending ? footer : <ApprovalOutcomeFooter approval={approval} />}>
      <InboxDetailHeader
        icon={Icon}
        iconClassName={approvalKindIconClassName(approval.kind)}
        label={approvalKindDisplayLabel(approval)}
        status={
          pending ? (
            <InboxDetailStatus tone="warn">Waiting for decision</InboxDetailStatus>
          ) : undefined
        }
        title={approvalTitle(approval, agentName)}
        meta={<ApprovalMeta approval={approval} agentName={agentName} />}
      />
      <div className="mt-5 flex flex-col gap-4">{children}</div>
    </InboxDetailShell>
  );
}

export function ApprovalNoteField({
  value,
  onChange,
  testId,
}: {
  value: string;
  onChange: (value: string) => void;
  testId: string;
}) {
  return (
    <Input
      value={value}
      placeholder="Add a note (optional)"
      onChange={(event) => {
        onChange(event.target.value);
      }}
      className="h-9 border-border/70 bg-background text-sm"
      data-testid={testId}
    />
  );
}

function ApprovalMeta({
  approval,
  agentName,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
}) {
  const timeZone = useOrgTimeZone();
  const agent = useAgentStore((state) => state.byId(approval.agentId));
  let avatar: ReactNode = null;
  if (agent) {
    avatar = (
      <AgentRecordAvatar
        agent={agent}
        size="sm"
        title={agent.name}
        className="size-[18px] text-[7px]"
      />
    );
  } else if (agentName) {
    avatar = (
      <AgentAvatar
        initials={initialsFromName(agentName)}
        color={null}
        size="sm"
        title={agentName}
        className="size-[18px] text-[7px]"
      />
    );
  }
  return (
    <>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground/80">
        {avatar}
        <span className="truncate font-medium">
          {agentName ?? `${approval.agentId.slice(0, 8)}…`}
        </span>
      </span>
      <InboxDetailMetaSeparator />
      <time dateTime={approval.createdAt} className="tabular-nums">
        {formatDayTime(approval.createdAt, timeZone)}
      </time>
      {approval.target ? (
        <>
          <InboxDetailMetaSeparator />
          <span>
            For{' '}
            <span className="font-medium text-foreground/80">{approval.target.displayName}</span>
          </span>
        </>
      ) : null}
    </>
  );
}

function ApprovalOutcomeFooter({ approval }: { approval: InboxApprovalRecord }) {
  const timeZone = useOrgTimeZone();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
      <StatusDot tone={statusTone(approval.status)} />
      <span
        className={cn(
          'font-medium',
          approval.status === 'approved' && 'text-status-ok',
          approval.status === 'denied' && 'text-destructive',
          approval.status === 'cancelled' && 'text-status-warn',
          (approval.status === 'pending' || approval.status === 'superseded') &&
            'text-foreground/80',
        )}
      >
        {statusLabel(approval.status)}
      </span>
      <span>by {deciderLabel(approval)}</span>
      {approval.decidedAt ? (
        <span className="tabular-nums">{formatDayTime(approval.decidedAt, timeZone)}</span>
      ) : null}
    </div>
  );
}
