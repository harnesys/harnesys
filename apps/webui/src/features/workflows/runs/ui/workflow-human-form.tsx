import type { GetWorkflowRunResponse, WorkflowHumanTask } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { CheckIcon, SendIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { WorkflowArgumentsForm } from '@/features/workflows/common';
import {
  respondWorkflowHumanTask,
  workflowHumanTasksQueryKey,
  workflowRunQueryKey,
  workflowRunsQueryKey,
} from '@/shared/api/workflows';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Spinner } from '@/shared/ui/spinner';
import { StatusDot } from '@/shared/ui/status-dot';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { classifyRunActionError, makeIdempotencyKey } from '../model/run-controls';
import {
  HUMAN_TASK_KIND_LABELS,
  type HumanTaskDraft,
  humanTaskDeadlineLabel,
  humanTaskRespondBody,
  humanTaskRespondedSummary,
  humanTaskSchema,
  humanTaskStatusVisual,
  humanTaskSubmitLabel,
  initialHumanTaskValues,
  validateHumanTaskDraft,
} from '../model/run-human';

export interface WorkflowHumanFormProps {
  orgId: string;
  task: WorkflowHumanTask;
  onResponded?: (task: WorkflowHumanTask) => void;
  compact?: boolean;
  className?: string;
  testId?: string;
}

function controlPrefixFor(testId: string): string {
  return testId === 'workflow-human-form' ? 'workflow-human' : testId;
}

function TaskMeta({ task }: { task: WorkflowHumanTask }) {
  const deadline = humanTaskDeadlineLabel(task.deadlineAt);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
      <Badge variant="outline" className="font-normal">
        {HUMAN_TASK_KIND_LABELS[task.kind]}
      </Badge>
      {deadline === null ? null : <span>Due {deadline}</span>}
      {task.workflowName === undefined ? null : <span>{task.workflowName}</span>}
    </div>
  );
}

function RespondedSummary({ task, testId }: { task: WorkflowHumanTask; testId: string }) {
  const visual = humanTaskStatusVisual(task.status);
  const summary = humanTaskRespondedSummary(task);
  return (
    <div className="flex flex-col gap-1.5" data-testid={`${testId}-responded`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">{task.payload.title}</span>
        <Badge variant="outline" className="gap-1.5 font-normal" data-status={task.status}>
          <StatusDot tone={visual.tone} label={visual.label} />
          {visual.label}
        </Badge>
      </div>
      {summary === null ? null : (
        <p className="text-muted-foreground text-xs" data-testid={`${testId}-response-summary`}>
          {summary}
        </p>
      )}
    </div>
  );
}

interface SubmitState {
  busy: boolean;
  error: string | null;
}

export function WorkflowHumanForm({
  orgId,
  task,
  onResponded,
  compact = false,
  className,
  testId = 'workflow-human-form',
}: WorkflowHumanFormProps) {
  const queryClient = useQueryClient();
  const [localTask, setLocalTask] = useState(task);
  const [note, setNote] = useState('');
  const [answer, setAnswer] = useState('');
  const [state, setState] = useState<SubmitState>({ busy: false, error: null });
  const idempotencyRef = useRef({ taskId: '', key: '' });
  const prefix = controlPrefixFor(testId);

  useEffect(() => {
    setLocalTask(task);
    if (localTask.id !== task.id) {
      setNote('');
      setAnswer('');
      setState({ busy: false, error: null });
    }
  }, [task, localTask.id]);

  const idempotencyKeyFor = (taskId: string): string => {
    if (idempotencyRef.current.taskId !== taskId) {
      idempotencyRef.current = {
        taskId,
        key: makeIdempotencyKey('human', Date.now(), Math.random()),
      };
    }
    return idempotencyRef.current.key;
  };

  const refreshAfterRespond = (updated: WorkflowHumanTask): void => {
    queryClient.setQueryData<GetWorkflowRunResponse>(
      workflowRunQueryKey(orgId, updated.runId),
      (old) =>
        old === undefined
          ? old
          : {
              ...old,
              humanTasks: old.humanTasks.map((entry) =>
                entry.id === updated.id ? updated : entry,
              ),
            },
    );
    void queryClient.invalidateQueries({ queryKey: workflowRunQueryKey(orgId, updated.runId) });
    void queryClient.invalidateQueries({ queryKey: workflowHumanTasksQueryKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: workflowRunsQueryKey(orgId) });
  };

  const submitDraft = async (draft: HumanTaskDraft): Promise<void> => {
    const validation = validateHumanTaskDraft(localTask, draft);
    if (!validation.ok) {
      setState({ busy: false, error: validation.message });
      return;
    }
    setState({ busy: true, error: null });
    try {
      const updated = await respondWorkflowHumanTask(
        orgId,
        localTask.id,
        humanTaskRespondBody(validation.response, idempotencyKeyFor(localTask.id)),
      );
      setLocalTask(updated);
      setState({ busy: false, error: null });
      refreshAfterRespond(updated);
      onResponded?.(updated);
      toast.add({ title: 'Response submitted' });
    } catch (error) {
      const info = classifyRunActionError(error, 'Could not submit response');
      setState({ busy: false, error: info.description });
      toast.add({ type: 'error', title: info.title, description: info.description });
    }
  };

  if (localTask.status !== 'pending') {
    return (
      <div className={cn('min-w-0 rounded-lg border p-3', className)} data-testid={testId}>
        <RespondedSummary task={localTask} testId={testId} />
      </div>
    );
  }

  const errorNode =
    state.error === null ? null : (
      <ErrorNotice title="Could not submit" message={state.error} testId={`${prefix}-error`} />
    );

  if (localTask.kind === 'form') {
    return (
      <div
        className={cn('flex min-w-0 flex-col gap-3 rounded-lg border p-3', className)}
        data-testid={testId}
        data-task-id={localTask.id}
      >
        <div className="flex flex-col gap-1">
          <span className="font-medium text-sm">{localTask.payload.title}</span>
          {localTask.payload.prompt === undefined ? null : (
            <p className="whitespace-pre-wrap text-muted-foreground text-xs">
              {localTask.payload.prompt}
            </p>
          )}
          <TaskMeta task={localTask} />
        </div>
        <WorkflowArgumentsForm
          schema={humanTaskSchema(localTask)}
          initialValues={initialHumanTaskValues(localTask)}
          submitting={state.busy}
          submitLabel={humanTaskSubmitLabel(localTask)}
          submitTestId={`${prefix}-submit`}
          testId={`${prefix}-form`}
          idPrefix={`${prefix}-field`}
          onSubmit={(values) => submitDraft({ values })}
        />
        {errorNode}
      </div>
    );
  }

  if (localTask.kind === 'approval') {
    return (
      <div
        className={cn('flex min-w-0 flex-col gap-3 rounded-lg border p-3', className)}
        data-testid={testId}
        data-task-id={localTask.id}
      >
        <div className="flex flex-col gap-1">
          <span className="font-medium text-sm">{localTask.payload.title}</span>
          {localTask.payload.prompt === undefined ? null : (
            <p className="whitespace-pre-wrap text-muted-foreground text-xs">
              {localTask.payload.prompt}
            </p>
          )}
          <TaskMeta task={localTask} />
        </div>
        {compact ? null : (
          <Textarea
            rows={2}
            value={note}
            placeholder="Note (optional)"
            aria-label="Decision note"
            disabled={state.busy}
            data-testid={`${prefix}-note`}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
        {errorNode}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={state.busy}
            data-testid={`${prefix}-approve`}
            onClick={() => void submitDraft({ decision: 'approved', note })}
          >
            {state.busy ? (
              <Spinner className="size-3.5" />
            ) : (
              <CheckIcon aria-hidden="true" className="size-3.5" />
            )}
            Approve
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={state.busy}
            data-testid={`${prefix}-deny`}
            onClick={() => void submitDraft({ decision: 'denied', note })}
          >
            <XIcon aria-hidden="true" className="size-3.5" />
            Deny
          </Button>
        </div>
      </div>
    );
  }

  const options = localTask.payload.options ?? [];
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-3 rounded-lg border p-3', className)}
      data-testid={testId}
      data-task-id={localTask.id}
    >
      <div className="flex flex-col gap-1">
        <span className="font-medium text-sm">{localTask.payload.title}</span>
        {localTask.payload.prompt === undefined ? null : (
          <p className="whitespace-pre-wrap text-muted-foreground text-xs">
            {localTask.payload.prompt}
          </p>
        )}
        <TaskMeta task={localTask} />
      </div>
      {options.length === 0 ? null : (
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Answer options</legend>
          {options.map((option, index) => (
            <Button
              key={option}
              type="button"
              size="xs"
              variant={answer === option ? 'default' : 'outline'}
              aria-pressed={answer === option}
              disabled={state.busy}
              data-testid={`${prefix}-option-${index}`}
              onClick={() => setAnswer(option)}
            >
              {option}
            </Button>
          ))}
        </fieldset>
      )}
      <Textarea
        rows={compact ? 2 : 3}
        value={answer}
        placeholder="Your answer"
        aria-label="Answer"
        disabled={state.busy}
        data-testid={`${prefix}-answer`}
        onChange={(event) => setAnswer(event.target.value)}
      />
      {errorNode}
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={state.busy}
          data-testid={`${prefix}-submit`}
          onClick={() => void submitDraft({ answer })}
        >
          {state.busy ? (
            <Spinner className="size-3.5" />
          ) : (
            <SendIcon aria-hidden="true" className="size-3.5" />
          )}
          {humanTaskSubmitLabel(localTask)}
        </Button>
      </div>
    </div>
  );
}
