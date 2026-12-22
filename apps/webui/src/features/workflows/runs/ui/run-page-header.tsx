import type { WorkflowRun } from '@harnesys/contracts';
import { ArrowLeftIcon, WorkflowIcon } from 'lucide-react';
import { WorkflowRunStatusBadge } from '@/features/workflows/common';
import { Badge } from '@/shared/ui/badge';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import { formatTimestamp, shortId } from '../model/run-format';
import { RunControls } from './run-controls';
import type { UseRunActionsResult } from './use-run-actions';
import type { RunStreamConnection } from './use-run-live';

const CONNECTION_VISUALS: Record<RunStreamConnection, { label: string; tone: StatusDotTone }> = {
  idle: { label: 'Idle', tone: 'off' },
  connecting: { label: 'Connecting', tone: 'wait' },
  open: { label: 'Live', tone: 'live' },
  reconnecting: { label: 'Reconnecting', tone: 'warn' },
  closed: { label: 'Closed', tone: 'off' },
  forbidden: { label: 'No access', tone: 'danger' },
  not_found: { label: 'Not found', tone: 'danger' },
  error: { label: 'Offline', tone: 'danger' },
};

export interface RunPageHeaderProps {
  run: WorkflowRun;
  connection: RunStreamConnection;
  actions: UseRunActionsResult;
  onAmend: () => void;
  onBack?: () => void;
}

function runSubtitle(run: WorkflowRun): string {
  const parts: string[] = [];
  if (run.versionNumber !== undefined) {
    parts.push(`v${run.versionNumber}`);
  }
  parts.push(`run ${shortId(run.id)}`);
  parts.push(run.origin);
  parts.push(formatTimestamp(run.createdAt));
  return parts.join(' · ');
}

export function RunPageHeader({ run, connection, actions, onAmend, onBack }: RunPageHeaderProps) {
  const connectionVisual = CONNECTION_VISUALS[connection];
  return (
    <header className="shrink-0" data-testid="workflow-run-header">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <WorkflowIcon aria-hidden="true" className="size-4" />
          </PageHeaderIcon>
        }
        titlePrefix={
          onBack === undefined ? undefined : (
            <button
              type="button"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Back"
              aria-label="Back"
              data-testid="workflow-run-back"
              onClick={onBack}
            >
              <ArrowLeftIcon aria-hidden="true" className="size-4" />
            </button>
          )
        }
        title={<span data-testid="workflow-run-title">{run.definitionName ?? 'Workflow run'}</span>}
        subtitleRow={
          <div className="flex h-4 min-w-0 items-center gap-1.5">
            <Badge
              variant="outline"
              className="h-4 gap-1 px-1.5 py-0 font-normal text-[10px] text-muted-foreground"
              data-testid="run-connection-state"
              data-state={connection}
            >
              <StatusDot tone={connectionVisual.tone} label={connectionVisual.label} />
              {connectionVisual.label}
            </Badge>
            <span
              className="min-w-0 truncate text-[11px] text-muted-foreground leading-4"
              data-testid="workflow-run-subtitle"
            >
              {runSubtitle(run)}
            </span>
            <span
              className="inline-flex shrink-0 items-center"
              data-testid="workflow-run-status"
              data-status={run.status}
            >
              <WorkflowRunStatusBadge
                status={run.status}
                className="h-4 gap-1 px-1.5 py-0 text-[10px]"
              />
            </span>
          </div>
        }
        actions={<RunControls run={run} actions={actions} onAmend={onAmend} />}
      />
    </header>
  );
}
