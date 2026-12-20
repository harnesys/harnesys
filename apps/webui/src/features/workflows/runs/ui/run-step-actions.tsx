import type { WorkflowNode, WorkflowStep } from '@harnesys/contracts';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import {
  makeIdempotencyKey,
  type StepActionDescriptor,
  stepActionsAvailability,
} from '../model/run-controls';
import { RunConfirmDialog } from './run-confirm-dialog';
import { RetryInputDialog } from './run-retry-input-dialog';
import type { UseRunActionsResult } from './use-run-actions';

function ActionButton({
  descriptor,
  label,
  testId,
  pending,
  onClick,
}: {
  descriptor: StepActionDescriptor;
  label: string;
  testId: string;
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant={label === 'Restart' ? 'destructive' : 'outline'}
      disabled={!descriptor.enabled || pending}
      title={descriptor.disabledReason ?? label}
      data-testid={testId}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

export interface RunStepActionsProps {
  step: WorkflowStep | null;
  node: WorkflowNode;
  actions: UseRunActionsResult;
}

export function RunStepActions({ step, node, actions }: RunStepActionsProps) {
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [retryInputOpen, setRetryInputOpen] = useState(false);
  const availability = stepActionsAvailability(step, node.type);
  const pending = step === null ? false : actions.isPending(`step:${step.pathKey}`);
  if (step === null) {
    return null;
  }
  const runRetry = (kind: 'retry' | 'restart'): void => {
    void actions.retryStep(step.pathKey, kind);
  };
  const submitRetryInput = async (input: unknown): Promise<void> => {
    const result = await actions.retryStep(step.pathKey, 'retry-with-input', {
      input,
      idempotencyKey: makeIdempotencyKey('step-input'),
    });
    if (result !== null) {
      setRetryInputOpen(false);
    }
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="run-step-actions">
        <ActionButton
          descriptor={availability.retry}
          label="Retry"
          testId="run-step-retry"
          pending={pending}
          onClick={() => runRetry('retry')}
        />
        <ActionButton
          descriptor={availability.restart}
          label="Restart"
          testId="run-step-restart"
          pending={pending}
          onClick={() => setConfirmRestart(true)}
        />
        <ActionButton
          descriptor={availability.retryWithInput}
          label="Retry with input"
          testId="run-step-retry-input"
          pending={pending}
          onClick={() => setRetryInputOpen(true)}
        />
      </div>
      <RunConfirmDialog
        open={confirmRestart}
        onOpenChange={setConfirmRestart}
        title="Restart active attempt?"
        description="The current attempt is cancelled and a new attempt starts for this step. Previous attempts stay in history."
        confirmLabel="Restart"
        destructive
        pending={pending}
        onConfirm={() => {
          setConfirmRestart(false);
          runRetry('restart');
        }}
      />
      <RetryInputDialog
        open={retryInputOpen}
        onOpenChange={setRetryInputOpen}
        step={step}
        pending={pending}
        onSubmit={(input) => {
          void submitRetryInput(input);
        }}
      />
    </>
  );
}
