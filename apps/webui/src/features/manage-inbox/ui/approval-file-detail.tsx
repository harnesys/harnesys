import type { FileApprovalContext } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { EyeIcon, FileIcon, PencilIcon } from 'lucide-react';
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
import { fleetNodesQuery } from '@/shared/api';
import { isUuidText, shortTechnicalValue } from '../model/notification-fact';
import { useApprovalDecision } from '../model/use-approval-decision';
import { ApprovalDetailFrame, ApprovalNoteField } from './approval-detail-frame';
import { DecisionDeadline } from './inbox-card-badges';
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
  const nodes = useQuery(fleetNodesQuery);
  const pending = approval.status === 'pending';
  const toolName = approval.context.tool?.name;
  const selected = choice ?? defaultFileScope(file.canonicalPath, toolName);
  const canOnce = approval.options.includes('approve_once');
  const canAllow = approval.options.includes('approve') && selected !== null;
  const canRun = approval.options.includes('approve');
  const canBlock = approval.options.includes('block_path');
  const hostName = nodes.data?.find((node) => node.id === file.host)?.name;
  const hostText = hostName ?? (isUuidText(file.host) ? shortTechnicalValue(file.host) : file.host);
  const edit = file.action === 'edit';
  const path = pathParts(file.canonicalPath);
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
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
            {edit ? (
              <PencilIcon className="size-3.5" aria-hidden />
            ) : (
              <EyeIcon className="size-3.5" aria-hidden />
            )}
            {edit ? 'Edit access' : 'Read access'}
          </span>
          <span aria-hidden>·</span>
          <span>{file.runtime === 'container' ? 'Container' : 'Host'}</span>
          <span aria-hidden>·</span>
          <span className="min-w-0 break-all" title={file.host}>
            {hostText}
          </span>
        </div>
        <div className="flex items-start gap-2" title={file.canonicalPath}>
          <FileIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="flex min-w-0 flex-col gap-0.5">
            <code className="break-all font-mono text-[12.5px] text-foreground leading-relaxed">
              {path.base}
            </code>
            {path.parent ? (
              <code className="break-all font-mono text-[11px] text-muted-foreground leading-relaxed">
                {path.parent}
              </code>
            ) : null}
          </div>
        </div>
      </div>
      {pending ? (
        <>
          <section className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="font-medium text-[10.5px] text-muted-foreground uppercase tracking-wide">
                Remember this choice
              </h3>
              <span className="text-[11px] text-muted-foreground">
                Applies when you always allow
              </span>
            </div>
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

function pathParts(path: string): { base: string; parent: string } {
  const trimmed = path.endsWith('/') && path.length > 1 ? path.slice(0, -1) : path;
  const slash = trimmed.lastIndexOf('/');
  if (slash === -1) {
    return { base: trimmed, parent: '' };
  }
  return {
    base: trimmed.slice(slash + 1) || '/',
    parent: slash <= 0 ? '' : trimmed.slice(0, slash + 1),
  };
}
