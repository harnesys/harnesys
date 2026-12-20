import type {
  WorkflowDefinition,
  WorkflowEstimate,
  WorkflowPreflightResponse,
  WorkflowRun,
  WorkflowVersion,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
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

export interface WorkflowRunDialogData {
  orgId: string;
  definition: WorkflowDefinition;
  inputSchema: JsonSchema;
  versions: readonly WorkflowVersion[];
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

function PreflightPreview({ preflight }: { preflight: WorkflowPreflightResponse }) {
  return (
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
  );
}

function WorkflowRunDialog({
  data,
  onResolve,
}: DialogComponentProps<WorkflowRun | null, WorkflowRunDialogData>) {
  const orgId = data?.orgId ?? '';
  const definition = data?.definition;
  const schema = data?.inputSchema ?? {};
  const versions = data?.versions ?? [];
  const publishedVersions = versions.filter((version) => version.status === 'published');
  const [versionId, setVersionId] = useState('active');
  const [inputs, setInputs] = useState<Record<string, unknown>>(() =>
    initialWorkflowInputs(schema),
  );
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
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
  const requiresConfirmation = preflight.data?.confirmationRequired ?? true;
  const submit = async (nextInputs: Record<string, unknown>) => {
    if (requiresConfirmation && !confirmed) {
      setSubmitError('Confirm the run before starting.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const run = await startWorkflowRun(orgId, {
        workflowId: definition.id,
        ...(versionId === 'active' ? {} : { versionId }),
        inputs: nextInputs,
        origin: 'ui',
        confirm: true,
      });
      onResolve?.(run);
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : 'Could not start workflow run');
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="flex max-h-[70vh] min-h-0 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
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
                setVersionId(next);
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
          {publishedVersions.length === 0 ? (
            <p className="text-[10px] text-amber-600 dark:text-amber-400">
              No published version yet — publish a version before running.
            </p>
          ) : null}
        </div>
        <WorkflowArgumentsForm
          schema={schema}
          submitLabel="Start run"
          submitting={submitting}
          submitError={submitError}
          testId="workflow-run-arguments"
          onValuesChange={setInputs}
          onSubmit={submit}
        />
        {preflight.data ? <PreflightPreview preflight={preflight.data} /> : null}
        {preflight.isError ? (
          <p className="text-[10px] text-muted-foreground">
            Preflight preview is unavailable; the server still validates the run.
          </p>
        ) : null}
        {requiresConfirmation ? (
          <label className="flex items-start gap-2 text-xs" htmlFor="workflow-run-confirm">
            <Checkbox
              id="workflow-run-confirm"
              checked={confirmed}
              onCheckedChange={(checked) => setConfirmed(checked === true)}
              data-testid="workflow-run-confirm"
            />
            <span>I confirm this run with the selected version, agents and scripts.</span>
          </label>
        ) : null}
        {submitError === null ? null : (
          <ErrorNotice title="Run failed" message={submitError} testId="workflow-run-error" />
        )}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onResolve?.(null)}>
          Cancel
        </Button>
      </DialogFooter>
    </div>
  );
}
