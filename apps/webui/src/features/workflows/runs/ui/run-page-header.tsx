import type { WorkflowRun, WorkflowRunControlAction } from '@harnesys/contracts';
import {
  HourglassIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
  WorkflowIcon,
  XIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { WorkflowRunStatusBadge } from '@/features/workflows/common';
import { workflowRunOriginLabel } from '@/features/workflows/library/model/workflow-library';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { PageHeader, type PageHeaderAction, PageHeaderIcon } from '@/shared/ui/page-header';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import {
  canAmendRun,
  type RunControlDescriptor,
  retryRunAvailability,
  runControlDescriptors,
} from '../model/run-controls';
import { shortId } from '../model/run-format';
import { RunConfirmDialog } from './run-confirm-dialog';
import type { UseRunActionsResult } from './use-run-actions';
import type { RunStreamConnection } from './use-run-live';

const CONNECTION_VISUALS: Record<RunStreamConnection, { label: string; tone: StatusDotTone }> = {
  idle: { label: 'Idle', tone: 'off' },
  connecting: { label: 'Connecting', tone: 'wait' },
  open: { label: 'Live', tone: 'live' },
  reconnecting: { label: 'Reconnecting', tone: 'warn' },
  closed: { label: 'Settled', tone: 'off' },
  forbidden: { label: 'No access', tone: 'danger' },
  not_found: { label: 'Not found', tone: 'danger' },
  error: { label: 'Offline', tone: 'danger' },
};

const CONTROL_ICONS: Record<WorkflowRunControlAction, typeof PauseIcon> = {
  pause: PauseIcon,
  resume: PlayIcon,
  'soft-stop': HourglassIcon,
  stop: SquareIcon,
  cancel: XIcon,
};

export interface RunPageHeaderProps {
  run: WorkflowRun;
  connection: RunStreamConnection;
  actions: UseRunActionsResult;
  onAmend: () => void;
  onOpenWorkflow?: () => void;
}

function runSubtitle(run: WorkflowRun, timeZone: string): string {
  const parts: string[] = [];
  if (run.versionNumber !== undefined) {
    parts.push(`v${run.versionNumber}`);
  }
  parts.push(`run ${shortId(run.id)}`);
  parts.push(workflowRunOriginLabel(run.origin));
  parts.push(formatDayTime(run.createdAt, timeZone));
  return parts.join(' · ');
}

export function RunPageHeader({
  run,
  connection,
  actions,
  onAmend,
  onOpenWorkflow,
}: RunPageHeaderProps) {
  const timeZone = useOrgTimeZone();
  const connectionVisual = CONNECTION_VISUALS[connection];
  const [confirming, setConfirming] = useState<RunControlDescriptor | null>(null);
  const descriptors = runControlDescriptors(run);
  const retry = retryRunAvailability(run);
  const amend = canAmendRun(run);
  const retryPending = actions.isPending('retry-run');
  const confirmPending =
    confirming === null ? false : actions.isPending(`control:${confirming.action}`);
  const runControl = (descriptor: RunControlDescriptor): void => {
    if (!descriptor.enabled) {
      return;
    }
    if (descriptor.requiresConfirm) {
      setConfirming(descriptor);
      return;
    }
    void actions.control(descriptor.action);
  };
  const menu: PageHeaderAction[] = [
    ...descriptors.map((descriptor): PageHeaderAction => {
      const Icon = CONTROL_ICONS[descriptor.action];
      const pending = actions.isPending(`control:${descriptor.action}`);
      return {
        id: descriptor.action,
        label: descriptor.label,
        icon: <Icon aria-hidden="true" className="size-3.5" />,
        testId: `run-control-${descriptor.action}`,
        disabled: !descriptor.enabled || pending,
        variant:
          descriptor.action === 'stop' || descriptor.action === 'cancel'
            ? 'destructive'
            : 'outline',
        section:
          descriptor.action === 'stop' || descriptor.action === 'cancel' ? 'danger' : 'primary',
        onClick: () => runControl(descriptor),
      };
    }),
    {
      id: 'retry',
      label: 'Retry run',
      icon: <RotateCcwIcon aria-hidden="true" className="size-3.5" />,
      testId: 'run-control-retry',
      disabled: !retry.enabled || retryPending,
      section: 'secondary',
      onClick: () => {
        void actions.retryRun();
      },
    },
    {
      id: 'amend',
      label: 'Amend',
      icon: <PencilIcon aria-hidden="true" className="size-3.5" />,
      testId: 'run-control-amend',
      disabled: !amend.enabled,
      section: 'secondary',
      onClick: onAmend,
    },
    ...(onOpenWorkflow === undefined
      ? []
      : [
          {
            id: 'open-workflow',
            label: 'Open workflow',
            icon: <WorkflowIcon aria-hidden="true" className="size-3.5" />,
            testId: 'run-open-workflow',
            section: 'secondary' as const,
            onClick: () => onOpenWorkflow(),
          },
        ]),
  ];
  return (
    <header className="shrink-0" data-testid="workflow-run-header">
      <PageHeader
        icon={
          <PageHeaderIcon>
            <WorkflowIcon aria-hidden="true" className="size-4" />
          </PageHeaderIcon>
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
              {runSubtitle(run, timeZone)}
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
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={retry.enabled ? 'Retry run' : 'Retry unavailable'}
              aria-label="Retry run"
              className="text-muted-foreground"
              data-testid="run-retry-run-toolbar"
              disabled={!retry.enabled || retryPending}
              onClick={() => {
                void actions.retryRun();
              }}
            >
              <RotateCcwIcon aria-hidden="true" />
            </Button>
            {onOpenWorkflow === undefined ? null : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title="Open workflow"
                aria-label="Open workflow"
                className="text-muted-foreground"
                data-testid="run-open-workflow-toolbar"
                onClick={() => onOpenWorkflow()}
              >
                <WorkflowIcon aria-hidden="true" />
              </Button>
            )}
          </>
        }
        menu={menu}
      />
      {confirming === null ? null : (
        <RunConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setConfirming(null);
            }
          }}
          title={confirming.confirmTitle ?? confirming.label}
          description={confirming.confirmDescription ?? 'Proceed with this action?'}
          confirmLabel={confirming.label}
          destructive={confirming.destructive}
          pending={confirmPending}
          onConfirm={() => {
            const action = confirming.action;
            setConfirming(null);
            void actions.control(action);
          }}
        />
      )}
    </header>
  );
}
