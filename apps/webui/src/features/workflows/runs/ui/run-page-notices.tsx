import type { WorkflowRun } from '@harnesys/contracts';
import { workflowRunStatusVisual } from '@/features/workflows/common';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { RunHumanTasks } from './run-human-tasks';
import type { UseRunLiveResult } from './use-run-live';

export function RunPageNotices({ live, run }: { live: UseRunLiveResult; run: WorkflowRun }) {
  return (
    <>
      {live.streamError !== null && live.connection !== 'open' ? (
        <div className="shrink-0 px-3 py-2" data-testid="run-stream-error">
          <ErrorNotice
            title="Live updates interrupted"
            message={live.streamError}
            actions={
              <button
                type="button"
                className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent"
                onClick={() => void live.refetch()}
              >
                Reload
              </button>
            }
          />
        </div>
      ) : null}
      {run.error === null || run.error === undefined ? null : (
        <div className="shrink-0 px-3 py-2" data-testid="run-error-banner">
          <ErrorNotice
            title={`Run ${workflowRunStatusVisual(run.status).label}: ${run.error.code}`}
            message={run.error.message}
            testId="run-run-error"
          />
        </div>
      )}
      <RunHumanTasks tasks={live.state.humanTasks} />
    </>
  );
}
