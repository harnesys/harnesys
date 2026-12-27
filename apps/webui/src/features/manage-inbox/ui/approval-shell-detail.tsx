import {
  ApprovalButtons,
  defaultShellScope,
  type InboxApprovalRecord,
  ruleOf,
  ShellCommandBlock,
  shellCommandOf,
  shellScopeHint,
  shellScopeOptions,
} from '@/entities/approval';
import { isOldPendingAction } from '../model/approval-presentation';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';
import { DecisionDeadline, StaleWarning } from './inbox-card-badges';
import { InboxStopRunButton } from './inbox-stop-run-button';

export function ApprovalShellDetail({
  approval,
  agentName,
}: {
  approval: InboxApprovalRecord;
  agentName: string | null;
}) {
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval);
  const pending = approval.status === 'pending';
  const contextTool = approval.context.tool;
  const view = shellCommandOf(
    contextTool?.command !== undefined ? { command: contextTool.command } : undefined,
    contextTool?.inputPreview,
  );
  const selected = defaultShellScope(shellScopeOptions(view.command));
  const scopeHint = shellScopeHint(selected);
  const canOnce = approval.options.includes('approve_once');
  const canRule = approval.options.includes('approve');
  const canDeny = approval.options.includes('deny');
  const truncated = contextTool?.truncated === true && contextTool.command === undefined;
  const staleAction = isOldPendingAction(approval);
  const footer = pending ? (
    <div className="flex flex-col gap-3">
      <ApprovalNoteField value={note} onChange={setNote} testId="inbox-note" />
      <div className="flex flex-wrap items-center gap-2">
        <InboxStopRunButton approval={approval} />
        <ApprovalButtons
          busy={busy}
          onDeny={canDeny ? () => void decideWith('deny') : undefined}
          onAllowOnce={canOnce ? () => void decideWith('approve_once') : undefined}
          onAllowRun={
            canRule
              ? () => {
                  void decideWith('approve', undefined, undefined, 'run');
                }
              : undefined
          }
          onAlwaysAllow={() => {
            if (!selected) {
              return;
            }
            void decideWith('approve', ruleOf(selected, 'agent'));
          }}
          alwaysAllowDisabled={!canRule || truncated || selected === null}
          alwaysAllowReason={truncated ? 'Command preview is truncated' : undefined}
        />
      </div>
    </div>
  ) : undefined;
  return (
    <ApprovalDetailFrame approval={approval} agentName={agentName} footer={footer}>
      <section className="flex flex-col gap-1">
        <h3 className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
          Command
        </h3>
        <ShellCommandBlock
          view={view}
          className="max-h-72 rounded-md bg-muted/30 px-2.5 py-2 text-[12px]"
        />
        {scopeHint ? (
          <p className="font-mono text-[11px] text-muted-foreground">{scopeHint}</p>
        ) : null}
      </section>
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
    </ApprovalDetailFrame>
  );
}
