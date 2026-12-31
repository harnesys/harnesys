import { useQuery } from '@tanstack/react-query';
import { listWorkflowVersions, workflowsQuery, workflowVersionsQueryKey } from '@/shared/api';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { workflowVersionAvailability } from '../model/workflow-target';

const LATEST_VERSION = 'latest';

/** Workflow target fields: definition picker, optional pinned version, and JSON arguments. */
export function WorkflowTargetField({
  orgId,
  workflowId,
  workflowVersion,
  args,
  error,
  onWorkflow,
  onVersion,
  onArgs,
}: {
  orgId: string;
  workflowId: string;
  workflowVersion: string;
  args: string;
  error: string | null;
  onWorkflow: (workflowId: string) => void;
  onVersion: (workflowVersion: string) => void;
  onArgs: (args: string) => void;
}) {
  const workflows = useQuery(workflowsQuery(orgId));
  const versions = useQuery({
    queryKey: workflowVersionsQueryKey(orgId, workflowId),
    queryFn: () => listWorkflowVersions(orgId, workflowId),
    enabled: orgId.length > 0 && workflowId.length > 0,
  });
  const workflowList = workflows.data ?? [];
  const publishedWorkflows = workflowList.filter(
    (workflow) => workflow.activeVersion !== null && workflow.activeVersion !== undefined,
  );
  const selected = workflowList.find((workflow) => workflow.id === workflowId);
  const workflowUnavailable =
    workflows.isSuccess &&
    workflowId.length > 0 &&
    !publishedWorkflows.some((workflow) => workflow.id === workflowId);
  const items = [
    ...publishedWorkflows.map((workflow) => ({
      value: workflow.id,
      label: workflow.name,
    })),
    ...(workflowId.length > 0 && !publishedWorkflows.some((workflow) => workflow.id === workflowId)
      ? [
          {
            value: workflowId,
            label:
              workflows.isSuccess || workflows.isError
                ? 'Unpublished or missing workflow'
                : 'Selected workflow',
          },
        ]
      : []),
  ];
  const publishedVersions = (versions.data ?? []).filter(
    (version) => version.status === 'published',
  );
  const versionAvailability = workflowVersionAvailability(
    versions.data ?? [],
    workflowVersion,
    versions.isSuccess,
  );
  const versionUnavailable = versionAvailability === 'unavailable';
  const versionItems = [
    { value: LATEST_VERSION, label: 'Active published version' },
    ...publishedVersions.map((version) => ({
      value: version.id,
      label: `v${version.versionNumber}`,
    })),
    ...(workflowVersion !== '' &&
    versionAvailability !== 'published' &&
    versionAvailability !== 'active'
      ? [
          {
            value: workflowVersion,
            label:
              versionAvailability === 'unavailable'
                ? 'Unpublished or missing version'
                : 'Selected version',
          },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col gap-3" data-testid="workflow-target">
      <Field>
        <FieldLabel>Workflow</FieldLabel>
        <Select
          items={items}
          value={workflowId || null}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              onWorkflow(next);
            }
          }}
          aria-label="Workflow"
        >
          <SelectTrigger className="w-full" data-testid="workflow-target-workflow">
            <SelectValue placeholder="Select workflow" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {selected?.description ? <FieldDescription>{selected.description}</FieldDescription> : null}
        {workflows.isError ? (
          <p className="text-destructive text-xs">Could not load workflows.</p>
        ) : null}
        {workflowUnavailable ? (
          <p
            className="text-destructive text-xs"
            data-testid="workflow-target-workflow-unavailable"
          >
            This workflow is not published or no longer exists. Pick a published workflow.
          </p>
        ) : null}
      </Field>
      <Field>
        <FieldLabel>Version</FieldLabel>
        <Select
          items={versionItems}
          value={workflowVersion || LATEST_VERSION}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              onVersion(next === LATEST_VERSION ? '' : next);
            }
          }}
          aria-label="Workflow version"
          disabled={workflowId.length === 0}
        >
          <SelectTrigger
            className="w-full"
            data-testid="workflow-target-version"
            aria-invalid={versionUnavailable}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {versionItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <FieldDescription>
          Pin a published version for every fire, or leave it on the active published version.
        </FieldDescription>
        {versions.isError ? (
          <p className="text-destructive text-xs">Could not load workflow versions.</p>
        ) : null}
        {versionUnavailable ? (
          <p className="text-destructive text-xs" data-testid="workflow-target-version-unavailable">
            The pinned version is not published or no longer exists. Pick a published version or the
            active published version.
          </p>
        ) : null}
      </Field>
      <Field>
        <FieldLabel>Arguments (JSON)</FieldLabel>
        <Textarea
          value={args}
          onChange={(event) => onArgs(event.target.value)}
          rows={4}
          placeholder={'{"target": "main"}'}
          aria-label="Workflow arguments"
          data-testid="workflow-target-args"
          aria-invalid={error !== null}
        />
        <FieldDescription>
          Inputs passed to the workflow run. String values can reference the trigger payload with
          {' {{payload.path}}'}, {' {{title}}'}, {' {{text}}'} or {' {{fields}}'}; leave empty for
          no inputs.
        </FieldDescription>
        {error ? <p className="text-destructive text-xs">{error}</p> : null}
      </Field>
    </div>
  );
}
