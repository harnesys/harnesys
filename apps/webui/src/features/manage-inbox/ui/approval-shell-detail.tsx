import {
  ApprovalButtons,
  defaultShellScope,
  type InboxApprovalRecord,
  ruleOf,
  ShellCommandBlock,
  shellCommandOf,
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
      <div className="flex flex-col gap-2">
        <p className="font-medium text-[11px] text-muted-foreground">Command</p>
        <ShellCommandBlock
          view={view}
          className="max-h-72 rounded-xl border border-border/70 bg-muted/25 px-3.5 py-3 text-[12.5px]"
        />
      </div>
      {staleAction ? <StaleWarning /> : null}
      {pending ? <DecisionDeadline createdAt={approval.createdAt} /> : null}
    </ApprovalDetailFrame>
  );
}
