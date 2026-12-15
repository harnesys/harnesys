import { agentChangeFields } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { CheckIcon, ClockIcon, XIcon } from 'lucide-react';
import type { InboxApprovalRecord } from '@/entities/approval';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { listSourcesQuery } from '@/shared/api/sources';
import { useOrgId } from '@/shared/config/location';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalChangeField } from './approval-change-field';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';

export function ApprovalChangeDetail({
  approval,
  agentName,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
}) {
  const orgId = useOrgId() ?? '';
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval, { confirm: false });
  const timeZone = useOrgTimeZone();
  const pending = approval.status === 'pending';
  const change = approval.context.change;
  const fields = change === undefined ? [] : agentChangeFields(change.diff ?? {});
  const needsSources = fields.some(
    (field) => field.kind === 'sources' || field.kind === 'source-levels',
  );
  const sourcesQuery = useQuery({
    ...listSourcesQuery(orgId),
    enabled: Boolean(orgId) && needsSources,
  });
  const sourceNames = new Map(
    (sourcesQuery.data?.sources ?? []).map((source) => [source.id, source.name] as const),
  );
  const resolveSource = (raw: string): string | null => sourceNames.get(raw) ?? null;
  const reason = (change?.reason ?? (change === undefined ? approval.question : '')).trim();
  const footer = pending ? (
    <div className="flex flex-col gap-3">
      <ApprovalNoteField value={note} onChange={setNote} testId="agent-change-note" />
      <div className="flex flex-wrap items-center gap-2">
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
          className="ml-auto"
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
      <div className="flex flex-col gap-6">
        {reason.length > 0 ? (
          <section className="flex flex-col gap-1.5">
            <h3 className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
              Reason
            </h3>
            <p className="whitespace-pre-wrap break-words text-[13px] text-foreground/90 leading-relaxed">
              {reason}
            </p>
          </section>
        ) : null}
        {fields.length > 0 ? (
          <section className="flex flex-col gap-1">
            <h3 className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
              Changes
            </h3>
            <div className="flex flex-col divide-y divide-border/20">
              {fields.map((field) => (
                <ApprovalChangeField key={field.key} field={field} resolveSource={resolveSource} />
              ))}
            </div>
          </section>
        ) : null}
        {pending && change !== undefined ? (
          <div className="flex items-start gap-2 text-[12px] text-muted-foreground leading-relaxed">
            <ClockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              Expires {formatDayTime(change.expiresAt, timeZone)}. Nothing changes unless you
              approve.
            </span>
          </div>
        ) : null}
      </div>
    </ApprovalDetailFrame>
  );
}
