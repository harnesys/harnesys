import type {
  RespondWorkflowHumanTaskBody,
  WorkflowHumanTask,
  WorkflowHumanTaskKind,
  WorkflowHumanTaskResponse,
  WorkflowHumanTaskStatus,
  WorkflowStep,
} from '@harnesys/contracts';
import { initialJsonSchemaValue } from '../../common/model/json-schema-defaults';
import { errorsFromJsonSchemaIssues } from '../../common/model/json-schema-form-model';
import type { JsonSchema, JsonSchemaFormErrors } from '../../common/model/json-schema-types';
import { validateWorkflowInputs } from '../../common/model/json-schema-validate';

export interface HumanTaskDraft {
  decision?: 'approved' | 'denied';
  note?: string;
  values?: Record<string, unknown>;
  answer?: string;
}

export type HumanTaskValidationResult =
  | { ok: true; response: WorkflowHumanTaskResponse }
  | { ok: false; errors?: JsonSchemaFormErrors; message: string };

export interface HumanTaskStatusVisual {
  label: string;
  tone: 'live' | 'ok' | 'warn' | 'off';
}

export const HUMAN_TASK_STATUS_VISUALS: Record<WorkflowHumanTaskStatus, HumanTaskStatusVisual> = {
  pending: { label: 'Waiting for input', tone: 'live' },
  answered: { label: 'Answered', tone: 'ok' },
  expired: { label: 'Expired', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'off' },
};

export const HUMAN_TASK_KIND_LABELS: Record<WorkflowHumanTaskKind, string> = {
  approval: 'Approval',
  form: 'Form',
  question: 'Question',
};

export function humanTaskStatusVisual(status: WorkflowHumanTaskStatus): HumanTaskStatusVisual {
  return HUMAN_TASK_STATUS_VISUALS[status];
}

export function isPendingHumanTask(task: WorkflowHumanTask): boolean {
  return task.status === 'pending';
}

export function pendingHumanTasks(tasks: readonly WorkflowHumanTask[]): WorkflowHumanTask[] {
  return tasks.filter(isPendingHumanTask);
}

export function humanTaskMatchesStep(task: WorkflowHumanTask, step: WorkflowStep): boolean {
  if (task.stepId === step.id) {
    return true;
  }
  return task.pathKey !== null && task.pathKey !== undefined && task.pathKey === step.pathKey;
}

export function humanTasksForStep(
  tasks: readonly WorkflowHumanTask[],
  step: WorkflowStep | null | undefined,
): WorkflowHumanTask[] {
  if (step === null || step === undefined) {
    return [];
  }
  return tasks.filter((task) => humanTaskMatchesStep(task, step));
}

export function humanTaskSchema(task: WorkflowHumanTask): JsonSchema {
  return task.schema ?? {};
}

export function initialHumanTaskValues(task: WorkflowHumanTask): Record<string, unknown> {
  const initial = initialJsonSchemaValue(humanTaskSchema(task));
  return initial !== null && typeof initial === 'object' && !Array.isArray(initial)
    ? (initial as Record<string, unknown>)
    : {};
}

function validateApprovalDraft(draft: HumanTaskDraft): HumanTaskValidationResult {
  if (draft.decision !== 'approved' && draft.decision !== 'denied') {
    return { ok: false, message: 'Choose approve or deny' };
  }
  const note = draft.note?.trim() ?? '';
  if (note.length > 2000) {
    return { ok: false, message: 'Note must be 2000 characters or fewer' };
  }
  const response: WorkflowHumanTaskResponse =
    note.length > 0
      ? { kind: 'approval', decision: draft.decision, note }
      : { kind: 'approval', decision: draft.decision };
  return { ok: true, response };
}

function validateFormDraft(
  task: WorkflowHumanTask,
  draft: HumanTaskDraft,
): HumanTaskValidationResult {
  if (task.schema === null || task.schema === undefined) {
    return {
      ok: false,
      message: 'This human form step has no schema configured',
    };
  }
  const values = draft.values ?? {};
  const issues = validateWorkflowInputs(task.schema, values);
  if (issues.length > 0) {
    const errors = errorsFromJsonSchemaIssues(issues);
    const first = issues[0];
    let message = 'Form values are invalid';
    if (first !== undefined) {
      message =
        first.path.length === 0
          ? first.message
          : `${first.path.map(String).join('.')}: ${first.message}`;
    }
    return { ok: false, errors, message };
  }
  return { ok: true, response: { kind: 'form', values } };
}

function validateQuestionDraft(draft: HumanTaskDraft): HumanTaskValidationResult {
  const answer = draft.answer?.trim() ?? '';
  if (answer.length === 0) {
    return { ok: false, message: 'Enter an answer' };
  }
  if (answer.length > 8000) {
    return { ok: false, message: 'Answer must be 8000 characters or fewer' };
  }
  return { ok: true, response: { kind: 'question', answer } };
}

export function validateHumanTaskDraft(
  task: WorkflowHumanTask,
  draft: HumanTaskDraft,
): HumanTaskValidationResult {
  if (task.status !== 'pending') {
    return { ok: false, message: 'This task is no longer pending' };
  }
  if (task.kind === 'approval') {
    return validateApprovalDraft(draft);
  }
  if (task.kind === 'form') {
    return validateFormDraft(task, draft);
  }
  return validateQuestionDraft(draft);
}

export function humanTaskRespondBody(
  response: WorkflowHumanTaskResponse,
  idempotencyKey?: string,
): RespondWorkflowHumanTaskBody {
  const body: RespondWorkflowHumanTaskBody = { response };
  const key = idempotencyKey?.trim();
  if (key !== undefined && key.length > 0) {
    body.idempotencyKey = key;
  }
  return body;
}

export function humanTaskSubmitLabel(task: WorkflowHumanTask): string {
  if (task.kind === 'approval') {
    return 'Submit decision';
  }
  if (task.kind === 'form') {
    return 'Submit';
  }
  return 'Answer';
}

export function humanTaskRespondedSummary(task: WorkflowHumanTask): string | null {
  const response = task.response;
  if (response === null || response === undefined) {
    return null;
  }
  if (response.kind === 'approval') {
    return response.note === undefined || response.note.length === 0
      ? response.decision
      : `${response.decision}: ${response.note}`;
  }
  if (response.kind === 'question') {
    return response.answer;
  }
  return JSON.stringify(response.values);
}

export function humanTaskDeadlineLabel(deadlineAt: string | null | undefined): string | null {
  if (deadlineAt === null || deadlineAt === undefined) {
    return null;
  }
  const parsed = Date.parse(deadlineAt);
  if (Number.isNaN(parsed)) {
    return deadlineAt;
  }
  return new Date(parsed)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, 'Z');
}
