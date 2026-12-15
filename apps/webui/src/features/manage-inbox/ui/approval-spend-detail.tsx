import { CheckIcon, FlagIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import type { InboxApprovalRecord } from '@/entities/approval';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  budgetUnit,
  defaultBudgetAmount,
  extendBudgetAmount,
  isOldPendingAction,
} from '../model/approval-presentation';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';
import { DecisionDeadline, StaleWarning } from './inbox-card-badges';
import { InboxStopRunButton } from './inbox-stop-run-button';

export function ApprovalSpendDetail({
  approval,
  agentName,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
}) {
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval);
  const budget = approval.context.budget;
  const unit = budgetUnit(budget?.kind);
  const [amount, setAmount] = useState(() => String(defaultBudgetAmount(budget)));
  const pending = approval.status === 'pending';
  const staleAction = isOldPendingAction(approval);
  const canClose = approval.options.includes('close');
  const canDeny = approval.options.includes('deny');
  const parsed = Number(amount);
  const valid = Number.isFinite(parsed) && parsed >= 1;
  const extend = budget && valid ? extendBudgetAmount(budget.kind, parsed) : undefined;
  const percent =
    budget && budget.limit > 0 ? Math.min(100, Math.round((budget.used / budget.limit) * 100)) : 0;
  const footer = pending ? (
    <div className="flex flex-col gap-3">
      <ApprovalNoteField value={note} onChange={setNote} testId="inbox-note" />
      <div className="flex flex-wrap items-center gap-2">
        <InboxStopRunButton approval={approval} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={busy || (budget !== undefined && !valid)}
            onClick={() => {
              void decideWith('approve', undefined, extend);
            }}
            data-testid="inbox-approve"
          >
            <CheckIcon data-icon="inline-start" />
            {budget ? `Approve +${amount}` : 'Approve'}
          </Button>
          {canClose ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                void decideWith('close');
              }}
              data-testid="inbox-close"
            >
              <FlagIcon data-icon="inline-start" />
              Close now
            </Button>
          ) : null}
          {canDeny ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive"
              disabled={busy}
              onClick={() => {
                void decideWith('deny');
              }}
              data-testid="inbox-deny"
            >
              <XIcon data-icon="inline-start" />
              Deny
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  ) : undefined;
  return (
    <ApprovalDetailFrame approval={approval} agentName={agentName} footer={footer}>
      {budget ? (
        <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[12px] text-muted-foreground">Budget used</span>
            <span className="font-medium text-sm tabular-nums">
              {budget.used}
              <span className="font-normal text-muted-foreground">
                {' '}
                / {budget.limit} {unit}
              </span>
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted-foreground/15">
            <div
              className="h-full rounded-full bg-status-warn transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
          {pending ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-border/60 border-t pt-3">
              <label htmlFor="approval-extend-amount" className="text-[12px] text-muted-foreground">
                Extend by
              </label>
              <Input
                id="approval-extend-amount"
                value={amount}
                inputMode="numeric"
                onChange={(event) => {
                  setAmount(event.target.value);
                }}
                className="h-8 w-20 bg-background text-sm tabular-nums"
                data-testid="inbox-extend"
              />
              <span className="text-[12px] text-muted-foreground">{unit}</span>
            </div>
          ) : null}
        </div>
      ) : null}
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
    </ApprovalDetailFrame>
  );
}
