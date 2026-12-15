import type { ApprovalToolContext } from '@harnesys/contracts';
import { TerminalIcon } from 'lucide-react';
import type { InboxApprovalRecord } from '@/entities/approval';
import { Button } from '@/shared/ui/button';
import { isOldPendingAction, PRIMARY_DECISION_BUTTONS } from '../model/approval-presentation';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';
import { DecisionDeadline, StaleWarning } from './inbox-card-badges';
import { InboxStopRunButton } from './inbox-stop-run-button';

function ToolCallPanel({ tool }: { tool: ApprovalToolContext }) {
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <TerminalIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-mono text-[12px] text-foreground">{tool.name}</span>
      </div>
      {tool.inputPreview ? (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/30 px-2.5 py-2 font-mono text-[11px] text-foreground/85 leading-relaxed">
          {tool.inputPreview}
        </pre>
      ) : null}
    </section>
  );
}

export function ApprovalGenericDetail({
  approval,
  agentName,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
}) {
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval);
  const pending = approval.status === 'pending';
  const staleAction = isOldPendingAction(approval);
  const tool = approval.context.tool;
  const footer = pending ? (
    <div className="flex flex-col gap-3">
      <ApprovalNoteField value={note} onChange={setNote} testId="inbox-note" />
      <div className="flex flex-wrap items-center gap-2">
        <InboxStopRunButton approval={approval} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {PRIMARY_DECISION_BUTTONS.filter((button) =>
            approval.options.includes(button.option),
          ).map((button) => (
            <Button
              key={button.scope === undefined ? button.option : `${button.option}-${button.scope}`}
              type="button"
              variant={
                button.option === 'approve' && button.scope === undefined ? 'default' : 'outline'
              }
              size="sm"
              className={button.option === 'deny' ? 'text-destructive' : undefined}
              disabled={busy}
              onClick={() => {
                void decideWith(button.option, undefined, undefined, button.scope);
              }}
              data-testid={`inbox-${button.option}${button.scope ? `-${button.scope}` : ''}`}
            >
              <button.icon data-icon="inline-start" />
              {button.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  ) : undefined;
  return (
    <ApprovalDetailFrame approval={approval} agentName={agentName} footer={footer}>
      {tool ? <ToolCallPanel tool={tool} /> : null}
      {approval.context.note ? (
        <section className="flex flex-col gap-1.5">
          <h3 className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
            Note
          </h3>
          <p className="whitespace-pre-wrap break-words text-[13px] text-foreground/90 leading-relaxed">
            {approval.context.note}
          </p>
        </section>
      ) : null}
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
    </ApprovalDetailFrame>
  );
}
