import type {
  ApprovalDecisionScope,
  ApprovalOption,
  ApprovalRule,
  FileApprovalContext,
} from '@harnesys/contracts';
import { FileIcon } from 'lucide-react';
import { useState } from 'react';
import {
  ApprovalButtons,
  alwaysAllowLabelOf,
  defaultFileScope,
  FileBlockCheckbox,
  FileScopeCrumbs,
  type FileScopeOption,
  type InboxApprovalRecord,
  RememberPanel,
  ruleOf,
} from '@/entities/approval';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import {
  AgeBadge,
  ApprovalFooter,
  ApprovalKindBadge,
  ApprovalTargetLine,
  approvalCardClassName,
  approvalDetailBlockClassName,
  DecisionDeadline,
  StatusBadge,
} from './inbox-card-badges';
import { InboxStopRunButton } from './inbox-stop-run-button';

export function FileInboxCard({
  approval,
  file,
  agentName,
  pending,
  note,
  setNote,
  busy,
  onDecide,
}: {
  approval: InboxApprovalRecord;
  file: FileApprovalContext;
  agentName: string | undefined;
  pending: boolean;
  note: string;
  setNote: (value: string) => void;
  busy: boolean;
  onDecide: (
    decision: ApprovalOption,
    rule?: ApprovalRule,
    extend?: number,
    scope?: ApprovalDecisionScope,
  ) => void;
}) {
  const [blockPath, setBlockPath] = useState(false);
  const [choice, setChoice] = useState<FileScopeOption | null>(null);
  const toolName = approval.context.tool?.name;
  const selected = choice ?? defaultFileScope(file.canonicalPath, toolName);
  const canOnce = approval.options.includes('approve_once');
  const canAllow = approval.options.includes('approve') && selected !== null;
  const canRun = approval.options.includes('approve');
  const canBlock = approval.options.includes('block_path');
  return (
    <article className={approvalCardClassName(approval.kind, pending)} data-testid="inbox-card">
      <header className="flex items-center gap-2.5">
        <ApprovalKindBadge kind={approval.kind} icon={FileIcon} />
        <span className="min-w-0 truncate text-muted-foreground text-xs">
          {agentName ?? `${approval.agentId.slice(0, 8)}...`}
        </span>
        {pending ? (
          <AgeBadge createdAt={approval.createdAt} />
        ) : (
          <StatusBadge status={approval.status} />
        )}
      </header>
      <p className="text-sm leading-snug">{approval.question}</p>
      <ApprovalTargetLine approval={approval} />
      <div
        className={cn(
          approvalDetailBlockClassName(approval.kind),
          'w-fit font-mono text-[11px] text-muted-foreground',
        )}
      >
        {file.action === 'edit' ? 'Edit' : 'Read'} · {file.runtime} · {file.host}
      </div>
      {pending ? (
        <>
          <DecisionDeadline createdAt={approval.createdAt} />
          <RememberPanel>
            <FileScopeCrumbs
              path={file.canonicalPath}
              toolName={toolName}
              selectedPattern={selected?.pattern ?? ''}
              onSelect={setChoice}
              disabled={busy}
            />
            <FileBlockCheckbox checked={blockPath} onChange={setBlockPath} disabled={busy} />
          </RememberPanel>
          <div className="flex items-center gap-2 border-t pt-3">
            <Input
              value={note}
              placeholder="Note (optional)"
              onChange={(event) => {
                setNote(event.target.value);
              }}
              className="h-8 min-w-0 flex-1 text-xs"
              data-testid="inbox-note"
            />
            <div className="flex shrink-0 items-center gap-1.5">
              <InboxStopRunButton approval={approval} />
              <ApprovalButtons
                busy={busy}
                onDeny={() => {
                  onDecide(blockPath && canBlock ? 'block_path' : 'deny');
                }}
                onAllowOnce={
                  canOnce
                    ? () => {
                        onDecide('approve_once');
                      }
                    : undefined
                }
                onAllowRun={
                  canRun
                    ? () => {
                        onDecide('approve', undefined, undefined, 'run');
                      }
                    : undefined
                }
                onAlwaysAllow={() => {
                  if (!selected) {
                    return;
                  }
                  onDecide('approve', ruleOf(selected, 'agent'));
                }}
                alwaysAllowDisabled={!canAllow}
                alwaysAllowLabel={alwaysAllowLabelOf(selected, true)}
              />
            </div>
          </div>
        </>
      ) : (
        <ApprovalFooter approval={approval} />
      )}
    </article>
  );
}
