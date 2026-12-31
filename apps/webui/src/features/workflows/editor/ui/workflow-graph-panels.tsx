import type { WorkflowSpec } from '@harnesys/contracts';
import { drillBreadcrumbs, type WorkflowCanvasIssueInput } from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { resolveWorkflowValidationIssueLocation } from '../model/workflow-validation';
import { TextInspectorField } from './workflow-inspector-fields';

export function EdgeInspector({
  edgeId,
  label,
  from,
  to,
  fromHandle,
  readOnly,
  onChangeLabel,
  onDelete,
  onClose,
}: {
  edgeId: string;
  label: string | undefined;
  from: string;
  to: string;
  fromHandle: string;
  readOnly: boolean;
  onChangeLabel: (label: string | undefined) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-edge-inspector">
      <div className="flex shrink-0 items-center justify-between border-border border-b px-2.5 py-1.5">
        <span className="font-medium text-xs">Edge</span>
        <Button type="button" size="xs" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
        <div className="flex flex-col gap-2.5">
          <p className="break-all font-mono text-[10px] text-muted-foreground">
            {from}:{fromHandle} → {to}
          </p>
          <p className="font-mono text-[9px] text-muted-foreground">{edgeId}</p>
          <TextInspectorField
            id="wf-edge-label"
            label="Label"
            value={label ?? ''}
            placeholder="Default handle label"
            disabled={readOnly}
            onChange={(value) => {
              if (!readOnly) {
                onChangeLabel(value.length === 0 ? undefined : value);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit text-destructive"
            disabled={readOnly}
            onClick={onDelete}
            data-testid="workflow-edge-delete"
          >
            Remove edge
          </Button>
        </div>
      </div>
    </div>
  );
}

export function IssuesOverview({
  issues,
  spec,
  onSelectIssue,
}: {
  issues: readonly WorkflowCanvasIssueInput[];
  spec: WorkflowSpec;
  onSelectIssue: (issue: WorkflowCanvasIssueInput) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-graph-overview">
      <div className="shrink-0 border-border border-b px-2.5 py-2">
        <p className="font-medium text-xs">Workflow graph</p>
        <p className="mt-0.5 text-[10px] text-muted-foreground">
          Double-click a container to open its nested graph, drag from a handle to connect nodes.
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2">
        <p className="mb-1 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          Validation ({issues.length})
        </p>
        {issues.length === 0 ? (
          <p className="text-[10px] text-muted-foreground">
            No issues reported. Save the draft or publish a version from the header.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {issues.map((issue, index) => {
              const location = resolveWorkflowValidationIssueLocation(spec, issue);
              const navigable =
                location !== null &&
                (location.nodeId !== undefined || location.drillPath.length > 0);
              const container =
                location !== null && location.drillPath.length > 0
                  ? drillBreadcrumbs(spec.graph, location.drillPath).at(-1)?.label
                  : undefined;
              const nodeId = location?.nodeId;
              let prefix: string | undefined;
              if (nodeId === undefined) {
                prefix = container;
              } else if (container === undefined) {
                prefix = nodeId;
              } else {
                prefix = `${container} / ${nodeId}`;
              }
              return (
                <li key={`${index}-${issue.message}`}>
                  <button
                    type="button"
                    disabled={!navigable}
                    className={cn(
                      'w-full rounded px-1 py-0.5 text-left text-[10px] leading-snug',
                      issue.severity === 'warning' ? 'text-amber-500' : 'text-destructive',
                      navigable && 'hover:bg-accent',
                    )}
                    onClick={() => {
                      if (navigable) {
                        onSelectIssue(issue);
                      }
                    }}
                  >
                    {prefix === undefined ? null : (
                      <span className="font-mono opacity-70">{prefix}: </span>
                    )}
                    {issue.message}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
