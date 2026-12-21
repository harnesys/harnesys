import type { InboxItem, WorkflowHumanTask } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { WorkflowHumanForm } from '@/features/workflows/runs';
import { listWorkflowHumanTasks } from '@/shared/api/workflows';
import { Spinner } from '@/shared/ui/spinner';
import { pickWorkflowHumanTask, workflowHumanTaskIdFromItem } from '../model/inbox-navigation';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function runIdOfItem(item: InboxItem): string | null {
  for (const field of item.fields) {
    if (field.label.toLowerCase() === 'run') {
      const value = field.value.trim();
      if (UUID_PATTERN.test(value)) {
        return value;
      }
    }
  }
  if (item.sourceKind === 'workflow_run' && item.sourceId !== null) {
    const taskId = workflowHumanTaskIdFromItem(item);
    if (taskId === null || item.sourceId !== taskId) {
      return item.sourceId;
    }
  }
  return null;
}

async function resolveHumanTask(orgId: string, item: InboxItem): Promise<WorkflowHumanTask | null> {
  const attempts: (() => Promise<WorkflowHumanTask[]>)[] = [];
  const runId = runIdOfItem(item);
  if (runId !== null) {
    attempts.push(() => listWorkflowHumanTasks(orgId, { runId, limit: 100 }));
  }
  attempts.push(() => listWorkflowHumanTasks(orgId, { limit: 100 }));
  for (const attempt of attempts) {
    const tasks = await attempt();
    const found = pickWorkflowHumanTask(tasks, item);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

export function WorkflowHumanTaskHost({ orgId, item }: { orgId: string; item: InboxItem }) {
  const taskId = workflowHumanTaskIdFromItem(item);
  const enabled = item.kind === 'workflow' && taskId !== null && orgId.length > 0;
  const query = useQuery({
    queryKey: [
      'workflow-human-tasks',
      orgId,
      'inbox',
      item.id,
      item.sourceKind ?? '',
      item.sourceId ?? '',
      taskId,
    ],
    queryFn: () => resolveHumanTask(orgId, item),
    enabled,
    retry: false,
  });
  if (item.kind !== 'workflow' || taskId === null) {
    return null;
  }
  if (query.isPending && enabled) {
    return (
      <div
        className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-muted-foreground text-xs"
        data-testid="workflow-human-task-loading"
      >
        <Spinner className="size-3.5" />
        Loading workflow input…
      </div>
    );
  }
  if (query.data !== undefined && query.data !== null) {
    return (
      <WorkflowHumanForm
        orgId={orgId}
        task={query.data}
        testId="inbox-workflow-human-form"
        compact
      />
    );
  }
  return (
    <div
      className="rounded-md border border-dashed px-3 py-2 text-muted-foreground text-xs leading-relaxed"
      data-testid="workflow-human-task-host"
    >
      {query.isError
        ? 'Workflow input could not be loaded here. Open the run to review the step and respond.'
        : 'Workflow human input is answered from the run page. Open the run to review the step and respond.'}
    </div>
  );
}
