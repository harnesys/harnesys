import { agentChangeSummaryLines } from '@harnesys/studio-shared';
import { CheckIcon, ClockIcon, XIcon } from 'lucide-react';
import type { InboxApprovalRecord } from '@/entities/approval';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';

export function ApprovalChangeDetail({
  approval,
  agentName,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
}) {
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval, { confirm: false });
  const timeZone = useOrgTimeZone();
  const pending = approval.status === 'pending';
  const change = approval.context.change;
  const lines = change === undefined ? [] : agentChangeSummaryLines(change.diff);
  const footer = pending ? (
    <div className="flex flex-col gap-3">
      <ApprovalNoteField value={note} onChange={setNote} testId="agent-change-note" />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          className="text-destructive"
          onClick={() => {
            void decideWith('deny');
          }}
          data-testid="agent-change-deny"
        >
          <XIcon data-icon="inline-start" />
          Deny
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => {
            void decideWith('approve');
          }}
          data-testid="agent-change-approve"
        >
          <CheckIcon data-icon="inline-start" />
          Approve
        </Button>
      </div>
    </div>
  ) : undefined;
  return (
    <ApprovalDetailFrame approval={approval} agentName={agentName} footer={footer}>
      {lines.length > 0 ? (
        <div className="flex flex-col gap-2">
          {lines.map((line) => (
            <div
              key={line.label}
              className="rounded-xl border border-border/70 bg-muted/20 px-3.5 py-3"
            >
              <p className="mb-1.5 font-medium text-[11px] text-muted-foreground">{line.label}</p>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11.5px] text-foreground/85 leading-relaxed">
                {line.value}
              </pre>
            </div>
          ))}
        </div>
      ) : null}
      {pending && change !== undefined ? (
        <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5 text-[12px] text-muted-foreground">
          <ClockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            Expires {formatDayTime(change.expiresAt, timeZone)}. Nothing is applied unless you
            approve.
          </span>
        </div>
      ) : null}
    </ApprovalDetailFrame>
  );
}
