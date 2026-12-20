import type { WorkflowEvent, WorkflowStep } from '@harnesys/contracts';
import { WorkflowPanelSection } from '@/features/workflows/common';
import { recentStepEvents } from '../model/run-events';
import { formatTimestamp } from '../model/run-format';
import { RunJsonBlock } from './run-json-block';

export function EventsSection({
  events,
  step,
  nodeId,
}: {
  events: readonly WorkflowEvent[];
  step: WorkflowStep | null;
  nodeId: string;
}) {
  const stepEvents = recentStepEvents(events, step, nodeId);
  return (
    <div data-testid="run-inspector-events">
      <WorkflowPanelSection title="Events" count={stepEvents.length}>
        {stepEvents.length === 0 ? (
          <p className="text-muted-foreground text-xs">No SSE events recorded for this step yet.</p>
        ) : (
          <ol className="flex min-w-0 flex-col gap-1.5">
            {stepEvents.map((event) => (
              <li
                key={event.id}
                className="rounded border text-[11px]"
                data-testid="run-event-row"
                data-event-type={event.type}
              >
                <details className="min-w-0 p-1.5">
                  <summary className="cursor-pointer font-mono text-[10px] text-muted-foreground">
                    #{event.seq} · {event.type} · {formatTimestamp(event.createdAt)}
                  </summary>
                  <RunJsonBlock
                    value={event.payload}
                    className="mt-1.5"
                    emptyLabel="No payload"
                    maxHeightClass="max-h-40"
                  />
                </details>
              </li>
            ))}
          </ol>
        )}
      </WorkflowPanelSection>
    </div>
  );
}
