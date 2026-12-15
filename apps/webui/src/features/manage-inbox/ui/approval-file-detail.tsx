import type { FileApprovalContext } from '@harnesys/contracts';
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
  ruleOf,
} from '@/entities/approval';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';
import { DecisionDeadline } from './inbox-card-badges';
import { InboxDetailMetaSeparator } from './inbox-detail-shell';
import { InboxStopRunButton } from './inbox-stop-run-button';

export function ApprovalFileDetail({
  approval,
  file,
  agentName,
}: {
  approval: InboxApprovalRecord;
  file: FileApprovalContext;
  agentName: string | null;
}) {
  const { note, setNote, busy, decideWith } = useApprovalDecision(approval);
  const [blockPath, setBlockPath] = useState(false);
  const [choice, setChoice] = useState<FileScopeOption | null>(null);
  const pending = approval.status === 'pending';
  const toolName = approval.context.tool?.name;
  const selected = choice ?? defaultFileScope(file.canonicalPath, toolName);
  const canOnce = approval.options.includes('approve_once');
  const canAllow = approval.options.includes('approve') && selected !== null;
  const canRun = approval.options.includes('approve');
  const canBlock = approval.options.includes('block_path');
  const footer = pending ? (
    <div className="flex flex-col gap-3">
      <ApprovalNoteField value={note} onChange={setNote} testId="inbox-note" />
      <div className="flex flex-wrap items-center gap-2">
        <InboxStopRunButton approval={approval} />
        <ApprovalButtons
          busy={busy}
          onDeny={() => {
            void decideWith(blockPath && canBlock ? 'block_path' : 'deny');
          }}
          onAllowOnce={canOnce ? () => void decideWith('approve_once') : undefined}
          onAllowRun={
            canRun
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
          alwaysAllowDisabled={!canAllow}
          alwaysAllowLabel={alwaysAllowLabelOf(selected, true)}
        />
      </div>
    </div>
  ) : undefined;
  return (
    <ApprovalDetailFrame approval={approval} agentName={agentName} footer={footer}>
      <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/20">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-border/60 border-b px-3.5 py-2.5 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
            <FileIcon className="size-3.5" aria-hidden />
            {file.action === 'edit' ? 'Edit access' : 'Read access'}
          </span>
          <InboxDetailMetaSeparator />
          <span>{file.runtime}</span>
          <InboxDetailMetaSeparator />
          <span>{file.host}</span>
        </div>
        <code className="block break-all px-3.5 py-3 font-mono text-[12px] text-foreground/90 leading-relaxed">
          {file.canonicalPath}
        </code>
      </div>
      {pending ? (
        <>
          <section className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/20 p-3.5">
            <p className="font-medium text-[11px] text-muted-foreground">Remember this choice</p>
            <FileScopeCrumbs
              path={file.canonicalPath}
              toolName={toolName}
              selectedPattern={selected?.pattern ?? ''}
              onSelect={setChoice}
              disabled={busy}
            />
            <FileBlockCheckbox checked={blockPath} onChange={setBlockPath} disabled={busy} />
          </section>
          <DecisionDeadline createdAt={approval.createdAt} />
        </>
      ) : null}
    </ApprovalDetailFrame>
  );
}
