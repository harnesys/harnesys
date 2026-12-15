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
    <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/20">
      <div className="flex items-center gap-2 border-border/60 border-b px-3.5 py-2.5">
        <TerminalIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="font-mono text-[12px] text-foreground">{tool.name}</span>
      </div>
      {tool.inputPreview ? (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words px-3.5 py-3 font-mono text-[11.5px] text-foreground/85 leading-relaxed">
          {tool.inputPreview}
        </pre>
      ) : null}
    </div>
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
        <p className="break-words rounded-xl border border-border/70 bg-muted/20 px-3.5 py-3 text-[13px] text-foreground/85 leading-relaxed">
          {approval.context.note}
        </p>
      ) : null}
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
    </ApprovalDetailFrame>
  );
}
