import { useQuery } from '@tanstack/react-query';
import {
  listWorkflowVersions,
  workflowVersionsQueryKey,
  workflowsQuery,
} from '@/shared/api';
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
  const items = (workflows.data ?? []).map((workflow) => ({
    value: workflow.id,
    label: workflow.name,
  }));
  const selected = (workflows.data ?? []).find((workflow) => workflow.id === workflowId);
  const versionItems = [
    { value: LATEST_VERSION, label: 'Active published version' },
    ...(versions.data ?? []).map((version) => ({
      value: version.id,
      label: `v${version.versionNumber}${version.status === 'published' ? '' : ' (draft)'}`,
    })),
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
        {selected?.description ? (
          <FieldDescription>{selected.description}</FieldDescription>
        ) : null}
        {workflows.isError ? (
          <p className="text-destructive text-xs">Could not load workflows.</p>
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
          <SelectTrigger className="w-full" data-testid="workflow-target-version">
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
          Pin a version for every fire, or leave it on the active published version.
        </FieldDescription>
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
