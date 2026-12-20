import type { WorkflowRun, WorkflowRunControlAction } from '@harnesys/contracts';
import {
  HourglassIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
  XIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Button, type ButtonVariant } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import {
  canAmendRun,
  type RunControlDescriptor,
  retryRunAvailability,
  runControlDescriptors,
} from '../model/run-controls';
import { RunConfirmDialog } from './run-confirm-dialog';
import type { UseRunActionsResult } from './use-run-actions';

const CONTROL_ICONS: Record<WorkflowRunControlAction, typeof PauseIcon> = {
  pause: PauseIcon,
  resume: PlayIcon,
  'soft-stop': HourglassIcon,
  stop: SquareIcon,
  cancel: XIcon,
};

export interface RunControlsProps {
  run: WorkflowRun;
  actions: UseRunActionsResult;
  onAmend?: () => void;
  compact?: boolean;
  testIdPrefix?: string;
  className?: string;
}

function controlTestId(prefix: string, action: WorkflowRunControlAction): string {
  return `${prefix}-${action}`;
}

function controlVariant(action: WorkflowRunControlAction): ButtonVariant {
  if (action === 'stop' || action === 'cancel') {
    return 'destructive';
  }
  if (action === 'resume') {
    return 'default';
  }
  return 'outline';
}

export function RunControls({
  run,
  actions,
  onAmend,
  compact = false,
  testIdPrefix = 'run-control',
  className,
}: RunControlsProps) {
  const [confirming, setConfirming] = useState<RunControlDescriptor | null>(null);
  const descriptors = runControlDescriptors(run);
  const retry = retryRunAvailability(run);
  const amend = canAmendRun(run);
  const onClick = (descriptor: RunControlDescriptor): void => {
    if (!descriptor.enabled) {
      return;
    }
    if (descriptor.requiresConfirm) {
      setConfirming(descriptor);
      return;
    }
    void actions.control(descriptor.action);
  };
  const retryPending = actions.isPending('retry-run');
  const confirmPending =
    confirming === null ? false : actions.isPending(`control:${confirming.action}`);
  const containerClass =
    className ??
    (compact ? 'flex flex-wrap items-center gap-1' : 'flex flex-wrap items-center gap-1.5');
  return (
    <>
      <div
        className={containerClass}
        role="toolbar"
        aria-label="Workflow run controls"
        data-testid={`${testIdPrefix}-bar`}
      >
        {descriptors.map((descriptor) => {
          const Icon = CONTROL_ICONS[descriptor.action];
          const pending = actions.isPending(`control:${descriptor.action}`);
          const visible = compact
            ? descriptor.action === 'pause' ||
              descriptor.action === 'resume' ||
              descriptor.action === 'stop'
            : true;
          if (!visible) {
            return null;
          }
          return (
            <Button
              key={descriptor.action}
              type="button"
              size={compact ? 'xs' : 'sm'}
              variant={controlVariant(descriptor.action)}
              disabled={!descriptor.enabled || pending}
              title={descriptor.disabledReason ?? descriptor.label}
              aria-label={descriptor.label}
              data-testid={controlTestId(testIdPrefix, descriptor.action)}
              onClick={() => onClick(descriptor)}
            >
              {pending ? (
                <Spinner className="size-3.5" />
              ) : (
                <Icon aria-hidden="true" className="size-3.5" />
              )}
              {compact ? null : <span>{descriptor.label}</span>}
            </Button>
          );
        })}
        <Button
          type="button"
          size={compact ? 'xs' : 'sm'}
          variant="outline"
          disabled={!retry.enabled || retryPending}
          title={retry.disabledReason ?? 'Retry failed run'}
          aria-label="Retry run"
          data-testid={`${testIdPrefix}-retry`}
          onClick={() => {
            void actions.retryRun();
          }}
        >
          {retryPending ? (
            <Spinner className="size-3.5" />
          ) : (
            <RotateCcwIcon aria-hidden="true" className="size-3.5" />
          )}
          {compact ? null : <span>Retry run</span>}
        </Button>
        {onAmend === undefined ? null : (
          <Button
            type="button"
            size={compact ? 'xs' : 'sm'}
            variant="outline"
            disabled={!amend.enabled}
            title={amend.reason ?? 'Amend unstarted steps'}
            aria-label="Amend run"
            data-testid={`${testIdPrefix}-amend`}
            onClick={onAmend}
          >
            <PencilIcon aria-hidden="true" className="size-3.5" />
            {compact ? null : <span>Amend</span>}
          </Button>
        )}
      </div>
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
    </>
  );
}
