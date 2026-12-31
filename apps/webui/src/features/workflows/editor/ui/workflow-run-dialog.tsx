import type {
  WorkflowDefinition,
  WorkflowEstimate,
  WorkflowPreflightResponse,
  WorkflowRun,
  WorkflowVersion,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import {
  initialWorkflowInputs,
  type JsonSchema,
  WorkflowArgumentsForm,
} from '@/features/workflows/common';
import { preflightWorkflow, startWorkflowRun } from '@/shared/api/workflows';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { ErrorNotice } from '@/shared/ui/error-notice';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import {
  buildWorkflowStartBody,
  classifyWorkflowStartError,
  WORKFLOW_RUN_CONFIRM_REQUIRED_MESSAGE,
  workflowRunRequiresConfirmation,
} from '../model/workflow-run-launch';

export interface WorkflowRunDialogData {
  orgId: string;
  definition: WorkflowDefinition;
  versions: readonly WorkflowVersion[];
  hasUnsavedChanges?: boolean;
  hasUnpublishedDraft?: boolean;
}

export function openWorkflowRunDialog(data: WorkflowRunDialogData): Promise<WorkflowRun | null> {
  return dialog.open(WorkflowRunDialog, {
    title: 'Run workflow',
    description: data.definition.name,
    className: 'sm:max-w-2xl',
    testId: 'workflow-run-dialog',
    data,
  });
}

function formatEstimate(estimate: WorkflowEstimate): string {
  if (estimate.kind === 'exact') {
    return String(estimate.value);
  }
  if (estimate.kind === 'range') {
    return estimate.max === null ? `${estimate.min}+` : `${estimate.min}–${estimate.max}`;
  }
  return 'unknown';
}

function formatEstimateCost(estimate: WorkflowEstimate): string {
  if (estimate.kind === 'exact') {
    return `$${estimate.value.toFixed(2)}`;
  }
  if (estimate.kind === 'range') {
    return estimate.max === null
      ? `$${estimate.min.toFixed(2)}+`
      : `$${estimate.min.toFixed(2)}–$${estimate.max.toFixed(2)}`;
  }
  return 'unknown';
}

function publishedVersionOf(
  data: WorkflowRunDialogData | undefined,
  versionId: string,
): WorkflowVersion | undefined {
  if (!data) {
    return undefined;
  }
  const published = data.versions
    .filter((version) => version.status === 'published')
    .sort((left, right) => right.versionNumber - left.versionNumber);
  if (versionId === 'active') {
    const active = data.definition.activeVersion;
    if (active !== undefined && active !== null) {
      return active;
    }
    const activeById = published.find((version) => version.id === data.definition.activeVersionId);
    return activeById ?? published[0];
  }
  return published.find((version) => version.id === versionId);
}

function inputSchemaForVersion(
  data: WorkflowRunDialogData | undefined,
  versionId: string,
): JsonSchema {
  return publishedVersionOf(data, versionId)?.inputSchema ?? {};
}

function PreflightPreview({ preflight }: { preflight: WorkflowPreflightResponse }) {
  return (
    <section className="flex flex-col gap-1.5" aria-label="Preflight">
      <span className="font-medium text-xs">Preflight</span>
      <div
        className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-2.5"
        data-testid="workflow-preflight"
      >
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <span className="block text-muted-foreground">Steps</span>
            <span className="font-mono">{formatEstimate(preflight.steps)}</span>
          </div>
          <div>
            <span className="block text-muted-foreground">Agent calls</span>
            <span className="font-mono">{formatEstimate(preflight.agentCalls)}</span>
          </div>
          <div>
            <span className="block text-muted-foreground">Cost</span>
            <span className="font-mono">{formatEstimateCost(preflight.costUsd)}</span>
          </div>
        </div>
        {preflight.scripts.length > 0 ? (
          <p className="truncate text-[11px] text-muted-foreground">
            Scripts: {preflight.scripts.map((script) => script.nodeId).join(', ')}
          </p>
        ) : null}
        {preflight.warnings.length > 0 ? (
          <ul className="flex flex-col gap-0.5">
            {preflight.warnings.map((warning, index) => (
              <li
                key={`${index}-${warning.code}`}
                className={
                  warning.severity === 'error'
                    ? 'text-[11px] text-destructive'
                    : 'text-[11px] text-amber-600 dark:text-amber-400'
                }
              >
                {warning.message}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

function WorkflowRunDialog({
  data,
  onResolve,
}: DialogComponentProps<WorkflowRun | null, WorkflowRunDialogData>) {
  const orgId = data?.orgId ?? '';
  const definition = data?.definition;
  const versions = data?.versions ?? [];
  const publishedVersions = versions
    .filter((version) => version.status === 'published')
    .sort((left, right) => right.versionNumber - left.versionNumber);
  const activeVersion = publishedVersionOf(data, 'active');
  const hasPublishedVersion = activeVersion !== undefined;
  const [versionId, setVersionId] = useState('active');
  const schema = inputSchemaForVersion(data, versionId);
  const [inputs, setInputs] = useState<Record<string, unknown>>(() =>
    initialWorkflowInputs(inputSchemaForVersion(data, 'active')),
  );
  const formId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const [forceConfirmation, setForceConfirmation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const attemptKeyRef = useRef<string | null>(null);
  const [submitError, setSubmitError] = useState<{
    title: string;
    description: string;
  } | null>(null);
  const debouncedInputs = useDebouncedValue(inputs, 350);
  const preflight = useQuery({
    queryKey: [
      'workflow-preflight',
      orgId,
      definition?.id ?? '',
      versionId,
      JSON.stringify(debouncedInputs),
    ],
    queryFn: () =>
      preflightWorkflow(orgId, {
        ...(definition === undefined ? {} : { workflowId: definition.id }),
        ...(versionId === 'active' ? {} : { versionId }),
        inputs: debouncedInputs,
        origin: 'ui',
      }),
    enabled: Boolean(orgId && definition),
    retry: false,
  });
  if (!definition) {
    return null;
  }
  const requiresConfirmation = workflowRunRequiresConfirmation(preflight.data, forceConfirmation);
  const updateInputs = (nextInputs: Record<string, unknown>) => {
    attemptKeyRef.current = null;
    setInputs(nextInputs);
    setConfirmed(false);
    setSubmitError(null);
  };
  const updateVersion = (nextVersionId: string) => {
    attemptKeyRef.current = null;
    setVersionId(nextVersionId);
    setInputs(initialWorkflowInputs(inputSchemaForVersion(data, nextVersionId)));
    setConfirmed(false);
    setSubmitError(null);
  };
  const submit = async (nextInputs: Record<string, unknown>) => {
    if (submitting) {
      return;
    }
    if (attemptKeyRef.current === null) {
      attemptKeyRef.current = crypto.randomUUID();
    }
    const decision = buildWorkflowStartBody({
      workflowId: definition.id,
      ...(versionId === 'active' ? {} : { versionId }),
      inputs: nextInputs,
      confirmed,
      requiresConfirmation,
      idempotencyKey: attemptKeyRef.current,
    });
    if (!decision.ok) {
      setSubmitError({
        title: 'Confirmation required',
        description: decision.error || WORKFLOW_RUN_CONFIRM_REQUIRED_MESSAGE,
      });
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const run = await startWorkflowRun(orgId, decision.body);
      onResolve?.(run);
    } catch (caught) {
      const info = classifyWorkflowStartError(caught);
      setSubmitError({ title: info.title, description: info.description });
      if (info.requiresReconfirmation) {
        setForceConfirmation(true);
        setConfirmed(false);
        void preflight.refetch();
      }
      toast.add({
        type: 'error',
        title: info.title,
        description: info.description,
      });
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="flex max-h-[70vh] min-h-0 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
        {data?.hasUnsavedChanges ? (
          <p
            className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
            data-testid="workflow-run-unsaved-warning"
          >
            You have unsaved changes. Runs use a published version; unsaved and unpublished draft
            edits are not included.
          </p>
        ) : null}
        {!data?.hasUnsavedChanges && data?.hasUnpublishedDraft ? (
          <p
            className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
            data-testid="workflow-run-draft-warning"
          >
            Saved draft changes are not included in runs until you publish a version.
          </p>
        ) : null}
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">Version</span>
          <Select
            items={[
              { value: 'active', label: 'Active version (latest published)' },
              ...publishedVersions.map((version) => ({
                value: version.id,
                label: `v${version.versionNumber}${version.publishedAt ? ` · ${version.publishedAt.slice(0, 10)}` : ''}`,
              })),
            ]}
            value={versionId}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                updateVersion(next);
              }
            }}
          >
            <SelectTrigger className="w-full" data-testid="workflow-run-version">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="active">Active version (latest published)</SelectItem>
                {publishedVersions.map((version) => (
                  <SelectItem key={version.id} value={version.id}>
                    v{version.versionNumber}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {!hasPublishedVersion ? (
            <p className="text-[10px] text-amber-600 dark:text-amber-400">
              No published version yet — publish a version before running.
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="font-medium text-xs">Inputs</span>
          <WorkflowArgumentsForm
            key={versionId}
            formId={formId}
            schema={schema}
            submitting={submitting}
            showSubmit={false}
            testId="workflow-run-arguments"
            onValuesChange={updateInputs}
            onSubmit={submit}
          />
        </div>
        {preflight.isPending ? (
          <p className="text-[11px] text-muted-foreground" data-testid="workflow-preflight-loading">
            Checking preflight…
          </p>
        ) : null}
        {preflight.data ? <PreflightPreview preflight={preflight.data} /> : null}
        {preflight.isError ? (
          <p className="text-[10px] text-muted-foreground">
            Preflight preview is unavailable; the server still validates the run.
          </p>
        ) : null}
        {submitError === null ? null : (
          <ErrorNotice
            title={submitError.title}
            message={submitError.description}
            testId="workflow-run-error"
          />
        )}
        {requiresConfirmation ? (
          <label className="flex items-start gap-2 text-xs" htmlFor="workflow-run-confirm">
            <Checkbox
              id="workflow-run-confirm"
              checked={confirmed}
              disabled={submitting}
              onCheckedChange={(checked) => setConfirmed(checked === true)}
              data-testid="workflow-run-confirm"
            />
            <span>I confirm this run with the selected version, agents and scripts.</span>
          </label>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          disabled={!hasPublishedVersion || submitting}
          data-testid="workflow-run-arguments-submit"
        >
          {submitting ? <Spinner className="size-3.5" /> : null}
          Start run
        </Button>
      </DialogFooter>
    </div>
  );
}
