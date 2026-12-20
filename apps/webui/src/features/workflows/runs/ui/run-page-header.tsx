import type { WorkflowRun } from '@harnesys/contracts';
import { WorkflowIcon } from 'lucide-react';
import { WorkflowRunStatusBadge } from '@/features/workflows/common';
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
    <header className="shrink-0 border-border border-b" data-testid="workflow-run-header">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <WorkflowIcon aria-hidden="true" />
          </PageHeaderIcon>
        }
        title={<span data-testid="workflow-run-title">{run.definitionName ?? 'Workflow run'}</span>}
        badge={
          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground"
              data-testid="run-connection-state"
              data-state={connection}
            >
              <StatusDot tone={connectionVisual.tone} label={connectionVisual.label} />
              {connectionVisual.label}
            </span>
            <span data-testid="workflow-run-status" data-status={run.status}>
              <WorkflowRunStatusBadge status={run.status} />
            </span>
          </span>
        }
        subtitle={<span data-testid="workflow-run-subtitle">{runSubtitle(run)}</span>}
        actions={
          <>
            {onBack === undefined ? null : (
              <button
                type="button"
                className="rounded-md border px-2 py-1 text-xs hover:bg-accent"
                data-testid="workflow-run-back"
                onClick={onBack}
              >
                Back
              </button>
            )}
            <RunControls run={run} actions={actions} onAmend={onAmend} />
          </>
        }
      />
    </header>
  );
}
