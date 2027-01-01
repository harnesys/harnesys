import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import { ExternalLinkIcon, LockIcon, XIcon } from 'lucide-react';
import {
  type WorkflowInlineEdgeSelection,
  type WorkflowInlineSelection,
  workflowNodeAppearance,
} from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { WorkflowNodeInspector } from './workflow-node-inspector';

export interface WorkflowInlineInspectorProps {
  selection?: WorkflowInlineSelection;
  edgeSelection?: WorkflowInlineEdgeSelection;
  nodeSpec?: WorkflowSpec | null;
  variables?: readonly string[];
  agents?: readonly WorkflowAgentOption[];
  workflowOptions?: readonly WorkflowOption[];
  orgId?: string;
  onOpenSubflow?: (workflowId: string, versionId?: string) => void;
  onClose: () => void;
}

function openDisabled(
  openWorkflowId: string | null,
  selection: WorkflowInlineSelection | undefined,
): boolean {
  if (openWorkflowId === null) {
    return true;
  }
  return selection?.node.subflow?.availability === 'missing';
}

export function WorkflowInlineInspector({
  selection,
  edgeSelection,
  nodeSpec,
  variables,
  agents,
  workflowOptions,
  orgId,
  onOpenSubflow,
  onClose,
}: WorkflowInlineInspectorProps) {
  const openWorkflowId = edgeSelection?.openWorkflowId ?? selection?.openWorkflowId ?? null;
  const openVersionId = edgeSelection?.openVersionId ?? selection?.openVersionId;
  const subflowName =
    edgeSelection?.subflowName ?? selection?.subflowName ?? selection?.subflowId ?? 'subflow';
  const canOpen =
    openWorkflowId !== null &&
    onOpenSubflow !== undefined &&
    !openDisabled(openWorkflowId, selection);
  if (selection !== undefined && nodeSpec !== undefined && nodeSpec !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-inline-inspector">
        <WorkflowNodeInspector
          node={selection.node.node}
          spec={nodeSpec}
          variables={variables ?? []}
          agents={agents ?? []}
          workflowOptions={workflowOptions ?? []}
          issues={[]}
          {...(orgId === undefined ? {} : { orgId })}
          readOnly
          deleteTitle="Read-only preview"
          readOnlyNotice={
            <div
              className="mx-3 mt-2 flex shrink-0 items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-700 leading-snug dark:text-amber-300"
              data-testid="workflow-inline-readonly-notice"
            >
              <span className="min-w-0 flex-1">
                {canOpen ? (
                  <>
                    Preview of <span className="font-medium">{subflowName}</span>. Open it to edit
                    this step.
                  </>
                ) : (
                  <>
                    Read-only preview of <span className="font-medium">{subflowName}</span>.
                    Double-click a node on the canvas to open its graph.
                  </>
                )}
              </span>
              {canOpen ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 shrink-0 gap-1 px-1.5 text-[10px]"
                  data-testid="workflow-inline-open-subflow"
                  onClick={() => onOpenSubflow?.(openWorkflowId, openVersionId)}
                >
                  <ExternalLinkIcon className="size-3" />
                  Open
                </Button>
              ) : null}
            </div>
          }
          onChange={() => {}}
          onDelete={() => {}}
          onClose={onClose}
        />
      </div>
    );
  }
  const node = selection?.node;
  const edge = edgeSelection?.edge;
  const appearance = node === undefined ? null : workflowNodeAppearance(node.node.type);
  const title = node === undefined ? 'Subflow edge' : (node.node.label ?? node.node.id);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-inline-inspector">
      <header className="flex shrink-0 items-center gap-2 border-border border-b px-3 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="-ml-1 shrink-0"
          aria-label="Close inspector"
          title="Close"
          data-testid="workflow-inline-inspector-close"
          onClick={onClose}
        >
          <XIcon />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-xs">{title}</p>
          <p className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
            <LockIcon className="size-2.5" aria-hidden="true" />
            read-only · {appearance === null ? 'edge' : appearance.label}
          </p>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs">
        <div className="rounded-lg border border-border/70 bg-muted/30 p-2.5 text-[11px] text-muted-foreground leading-relaxed">
          This {node === undefined ? 'edge' : 'node'} belongs to the inline preview of{' '}
          <span className="font-medium text-foreground">{subflowName}</span>. Open the subflow to
          inspect or change its steps.
        </div>
        <dl className="flex flex-col gap-1.5">
          {node === undefined ? (
            <>
              <InlineFact label="Edge" value={edge?.edge.id ?? ''} mono />
              <InlineFact label="From" value={edge?.edge.from ?? ''} mono />
              <InlineFact label="To" value={edge?.edge.to ?? ''} mono />
              <InlineFact label="Handle" value={edge?.edge.fromHandle ?? ''} mono />
              <InlineFact label="Path" value={edge?.id ?? ''} mono />
            </>
          ) : (
            <>
              <InlineFact label="Node" value={node.node.id} mono />
              <InlineFact label="Type" value={appearance?.label ?? node.node.type} />
              <InlineFact label="Path" value={node.id} mono />
              <DecisionNodeFacts node={node.node} />
              <LlmNodeFacts node={node.node} />
            </>
          )}
        </dl>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-full"
          disabled={!canOpen}
          data-testid="workflow-inline-open-subflow"
          onClick={() => {
            if (openWorkflowId !== null) {
              onOpenSubflow?.(openWorkflowId, openVersionId);
            }
          }}
        >
          <ExternalLinkIcon />
          Open subflow
        </Button>
      </div>
    </div>
  );
}

function DecisionNodeFacts({ node }: { node: WorkflowNode }) {
  if (node.type !== 'decision') {
    return null;
  }
  return (
    <>
      <InlineFact label="Questions" value={String(Object.keys(node.questions).length)} />
      <InlineFact
        label="Model"
        value={
          node.model === undefined ? 'Org default' : `${node.model.provider} / ${node.model.model}`
        }
        mono={node.model !== undefined}
      />
      <InlineFact label="State" value={typeof node.state === 'string' ? 'Text' : 'JSON object'} />
    </>
  );
}

function LlmNodeFacts({ node }: { node: WorkflowNode }) {
  if (node.type !== 'llm') {
    return null;
  }
  return (
    <>
      <InlineFact
        label="Model"
        value={node.model ?? 'Project default model'}
        mono={node.model !== undefined}
      />
      <InlineFact label="Tools" value={String(node.tools?.length ?? 0)} />
      {node.effort === undefined ? null : <InlineFact label="Effort" value={node.effort} mono />}
      {node.maxToolSteps === undefined ? null : (
        <InlineFact label="Max steps" value={String(node.maxToolSteps)} />
      )}
    </>
  );
}

function InlineFact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <dt className="w-20 shrink-0 text-[10px] text-muted-foreground leading-4">{label}</dt>
      <dd
        className={
          mono
            ? 'min-w-0 flex-1 break-all font-mono text-[10px] leading-4'
            : 'min-w-0 flex-1 leading-4'
        }
      >
        {value}
      </dd>
    </div>
  );
}
