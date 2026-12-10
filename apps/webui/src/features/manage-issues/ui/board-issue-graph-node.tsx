import type { IssueRecord } from '@harnesys/studio-shared';
import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { BanIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { issueReason, reasonSeverity } from '../model/issue-reasons';
import { failedLastRun, failedRunLabel } from '../model/issue-runs';
import { IssueReasonBadge } from './board-diagram-reason-badge';

export interface BoardIssueGraphNodeData {
  issue: IssueRecord;
  statusLabel: string;
  statusColor: string;
  isBlocked: boolean;
  blockedBy: string[];
  [key: string]: unknown;
}

export type BoardIssueGraphFlowNode = Node<BoardIssueGraphNodeData, 'board-issue-node'>;

export function BoardIssueGraphNode({ data, selected }: NodeProps<BoardIssueGraphFlowNode>) {
  const { issue, statusLabel, statusColor, isBlocked, blockedBy } = data;
  const reason = issueReason(issue);
  const severity = reason === null ? null : reasonSeverity(reason.code);
  const showReason = severity === 'warning' || severity === 'attention';
  const isRunning = reason?.code === 'running';
  const failedRun = isRunning ? null : failedLastRun(issue);
  const blockerCount = blockedBy.length;
  return (
    <div
      className={cn(
        'flex w-58 flex-col gap-1.5 rounded-lg border bg-card px-2.5 py-2 shadow-xs',
        isBlocked || failedRun ? 'border-destructive/50' : 'border-border',
        failedRun && 'bg-destructive/5',
        selected && 'ring-1 ring-sidebar-ring',
      )}
      data-testid={`board-issue-graph-node-${issue.id}`}
      title={issue.title}
    >
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={false}
        className="!size-1.5 !border-0 !bg-muted-foreground/40"
      />
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: statusColor }}
        />
        <span className="min-w-0 truncate font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
          {statusLabel}
        </span>
        {isBlocked ? (
          <span
            className="ml-auto flex shrink-0 items-center gap-0.5 rounded bg-destructive/10 px-1 py-0 font-medium text-[9px] text-destructive uppercase"
            title={`Blocked by ${blockerCount} card${blockerCount === 1 ? '' : 's'}`}
          >
            <BanIcon aria-hidden="true" className="size-2.5" />
            blocked
          </span>
        ) : null}
      </div>
      <p className="line-clamp-2 font-medium text-foreground text-xs leading-snug">{issue.title}</p>
      <div className="flex min-w-0 items-center gap-1 text-[10px] text-muted-foreground">
        <span className="min-w-0 truncate">{issue.assignee?.displayName ?? 'Unassigned'}</span>
        {isRunning ? (
          <span className="ml-auto flex shrink-0 items-center gap-1 text-live">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-live" />
            running
          </span>
        ) : null}
      </div>
      {failedRun ? (
        <span
          className="flex w-fit items-center gap-1 rounded bg-destructive/10 px-1.5 py-0 font-medium text-[9px] text-destructive uppercase"
          title={failedRun.stopReason ?? 'The last agent run did not finish successfully'}
        >
          run {failedRunLabel(failedRun.outcome)}
        </span>
      ) : null}
      {showReason && reason !== null ? <IssueReasonBadge reason={reason} /> : null}
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={false}
        className="!size-1.5 !border-0 !bg-muted-foreground/40"
      />
    </div>
  );
}
