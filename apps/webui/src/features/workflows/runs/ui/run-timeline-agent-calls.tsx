import type { RunTimelineEntry } from '../model/run-timeline';
import { useWorkflowAgentStepExecution } from '../model/use-agent-execution';
import { TimelineTraceCalls } from './run-timeline-trace-calls';

export interface TimelineAgentCallsProps {
  orgId: string;
  runId: string;
  entry: RunTimelineEntry;
}

export function TimelineAgentCalls({ orgId, runId, entry }: TimelineAgentCallsProps) {
  const active =
    entry.status === 'running' || entry.status === 'waiting' || entry.status === 'waiting_capacity';
  const attempt = Math.max(entry.attempt, 1) || 1;
  const query = useWorkflowAgentStepExecution({
    orgId,
    runId,
    pathKey: entry.pathKey,
    attempt,
    active,
  });
  const data = query.data;
  if (data === undefined || (data.llmCalls.length === 0 && data.toolCalls.length === 0)) {
    return null;
  }
  return (
    <TimelineTraceCalls
      llmCalls={data.llmCalls}
      toolCalls={data.toolCalls}
      testId={`run-timeline-agent-${entry.stepId}`}
      paddingLeft={36 + Math.min(entry.depth, 4) * 8}
    />
  );
}
