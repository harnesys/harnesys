import type { ApprovalOption } from '@harnesys/contracts';
import { agentChangeSummaryLines } from '@harnesys/studio-shared';
import { CheckIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useAgentStore } from '@/entities/agent';
import type { InboxApprovalRecord } from '@/entities/approval';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { useApprovalDecide } from '../model/use-approvals';
import {
  AgeBadge,
  ApprovalKindBadge,
  ApprovalTargetLine,
  approvalCardClassName,
  approvalDetailBlockClassName,
  StatusBadge,
} from './inbox-card-badges';

function ExpiryNote({ at }: { at: string }) {
  const timeZone = useOrgTimeZone();
  return (
    <div className="flex items-center gap-1.5 rounded-md bg-muted/50 px-2.5 py-1.5 text-muted-foreground text-xs">
      Expires {formatDayTime(at, timeZone)} — nothing is applied unless you approve
    </div>
  );
}

function capabilityLabel(threadMode: boolean, workspaceMode: boolean): string {
  if (threadMode) {
    return 'Thread mode';
  }
  return workspaceMode ? 'Thread workspace' : 'Capability change';
}

export function AgentChangeCard({ approval }: { approval: InboxApprovalRecord }) {
  const decide = useApprovalDecide();
  const [note, setNote] = useState('');
  const agentName = useAgentStore((state) =>
    state.items.find((agent) => agent.id === approval.agentId),
  )?.name;
  const change = approval.context.change;
  const pending = approval.status === 'pending';
  const lines = change === undefined ? [] : agentChangeSummaryLines(change.diff);
  const threadMode =
    change !== undefined &&
    Object.keys(change.diff).length === 1 &&
    change.diff.runMode !== undefined;
  const workspaceMode =
    change !== undefined &&
    Object.keys(change.diff).length === 1 &&
    change.diff.workspace !== undefined;
  const kindLabel = capabilityLabel(threadMode, workspaceMode);
  const decideWith = (decision: ApprovalOption) => {
    decide.mutate({
      approval,
      body: {
        decision,
        surface: 'web',
        ...(note.trim() === '' ? {} : { note: note.trim() }),
      },
    });
    setNote('');
  };
  return (
    <article
      className={approvalCardClassName('agent_change', pending)}
      data-testid="agent-change-card"
    >
      <header className="flex items-center gap-2.5">
        <ApprovalKindBadge kind="agent_change" icon={SlidersHorizontalIcon} label={kindLabel} />
        <span className="min-w-0 truncate text-muted-foreground text-xs">
          {agentName ?? `${approval.agentId.slice(0, 8)}…`}
        </span>
        {pending ? (
          <AgeBadge createdAt={approval.createdAt} />
        ) : (
          <StatusBadge status={approval.status} />
        )}
      </header>
      <p className="text-sm leading-snug">{approval.question}</p>
      <ApprovalTargetLine approval={approval} />
      {lines.length > 0 ? (
        <div className={approvalDetailBlockClassName('agent_change')}>
          <div className="flex max-h-40 w-full flex-col gap-1 overflow-y-auto">
            {lines.map((line) => (
              <div key={line.label} className="flex min-w-0 items-baseline gap-2">
                <span className="w-32 shrink-0 text-[10px] text-muted-foreground uppercase">
                  {line.label}
                </span>
                <span className="min-w-0 break-words font-mono text-[11px]">{line.value}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {pending && change !== undefined ? <ExpiryNote at={change.expiresAt} /> : null}
      {pending ? (
        <div className="flex items-center gap-2 border-t pt-3">
          <Input
            value={note}
            placeholder="Note (optional)"
            onChange={(event) => {
              setNote(event.target.value);
            }}
            className="h-8 min-w-0 flex-1 text-xs"
            data-testid="agent-change-note"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              disabled={decide.isPending}
              className="text-destructive"
              onClick={() => {
                decideWith('deny');
              }}
              data-testid="agent-change-deny"
            >
              <XIcon data-icon="inline-start" />
              Deny
            </Button>
            <Button
              size="sm"
              disabled={decide.isPending}
              onClick={() => {
                decideWith('approve');
              }}
              data-testid="agent-change-approve"
            >
              <CheckIcon data-icon="inline-start" />
              Approve
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
