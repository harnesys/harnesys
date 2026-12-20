import type { WorkflowHumanTask } from '@harnesys/contracts';
import { pendingHumanTasks } from '../model/run-human';
import { WorkflowHumanForm } from './workflow-human-form';

export interface RunHumanTasksProps {
  tasks: readonly WorkflowHumanTask[];
  onResponded?: (task: WorkflowHumanTask) => void;
}

export function RunHumanTasks({ tasks, onResponded }: RunHumanTasksProps) {
  const pending = pendingHumanTasks(tasks);
  if (pending.length === 0) {
    return null;
  }
  return (
    <section
      className="flex shrink-0 flex-col gap-2 border-border border-b bg-amber-500/5 p-3"
      aria-label="Pending human input"
      data-testid="run-human-tasks"
    >
      <div className="flex items-center gap-2">
        <span className="font-medium text-xs uppercase tracking-wide">Waiting for your input</span>
        <span className="rounded bg-amber-500/15 px-1.5 font-mono text-[10px] text-amber-700 dark:text-amber-400">
          {pending.length}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {pending.map((task) => (
          <div
            key={task.id}
            className="min-w-72 max-w-xl flex-1"
            data-testid={`run-human-task-${task.id}`}
          >
            <WorkflowHumanForm
              orgId={task.orgId}
              task={task}
              onResponded={onResponded}
              testId={`run-human-form-${task.id}`}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
