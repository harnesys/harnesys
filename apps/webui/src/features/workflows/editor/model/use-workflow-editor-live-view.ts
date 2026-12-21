import type { WorkflowSpec, WorkflowStep } from '@harnesys/contracts';
import { useMemo } from 'react';
import type { WorkflowDrillStep } from '@/features/workflows/common';
import { useRunNow } from '@/features/workflows/runs/ui/use-run-now';
import { buildWorkflowEditorLiveView, type WorkflowEditorLiveView } from './workflow-live-view';

export interface WorkflowGraphEditorLiveInput {
  active: boolean;
  steps: readonly WorkflowStep[];
}

const NO_STEPS: readonly WorkflowStep[] = [];

export function useWorkflowEditorLiveView(input: {
  spec: WorkflowSpec;
  drillPath: readonly WorkflowDrillStep[];
  live?: WorkflowGraphEditorLiveInput;
}): WorkflowEditorLiveView {
  const liveActive = input.live?.active ?? false;
  const now = useRunNow(liveActive);
  const liveSteps = input.live?.steps ?? NO_STEPS;
  return useMemo(
    () =>
      buildWorkflowEditorLiveView({
        spec: input.spec,
        drillPath: input.drillPath,
        steps: liveSteps,
        active: liveActive,
        now,
      }),
    [input.spec, input.drillPath, liveSteps, liveActive, now],
  );
}
