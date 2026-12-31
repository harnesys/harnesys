import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import { Trash2Icon, XIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  type WorkflowNodeIssue,
  workflowNodeAppearance,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Button } from '@/shared/ui/button';
import type { WorkflowAgentOption, WorkflowOption } from '../model/workflow-editor-types';
import { AgentNodeTabs } from './workflow-agent-tabs';
import { BranchFields, ForeachFields, LoopFields, ParallelFields } from './workflow-control-fields';
import { DecisionFields } from './workflow-decision-fields';
import { LlmNodeTabs } from './workflow-llm-tabs';
import {
  NodeLabelField,
  NodeOnErrorField,
  NodePhaseField,
  NodeRetryFields,
  NodeWorktreePolicyField,
} from './workflow-node-common-fields';
import {
  EndFields,
  FailFields,
  HttpFields,
  IssueOpFields,
  NoteFields,
  NotifyFields,
} from './workflow-output-fields';
import { HumanFields, ScriptFields, TransformFields, WaitFields } from './workflow-step-fields';
import { SubflowFields } from './workflow-subflow-fields';
import { ToolFields } from './workflow-tool-fields';

export interface WorkflowNodeInspectorProps {
  node: WorkflowNode;
  spec: WorkflowSpec;
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  workflowOptions: readonly WorkflowOption[];
  issues: readonly WorkflowNodeIssue[];
  orgId?: string;
  readOnly?: boolean;
  readOnlyNotice?: ReactNode;
  deleteTitle?: string;
  onChange: (node: WorkflowNode) => void;
  onDelete: () => void;
  onClose?: () => void;
}

export function WorkflowNodeInspector({
  node,
  spec,
  variables,
  agents,
  workflowOptions,
  issues,
  orgId,
  readOnly = false,
  readOnlyNotice,
  deleteTitle,
  onChange,
  onDelete,
  onClose,
}: WorkflowNodeInspectorProps) {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const appearance = workflowNodeAppearance(node.type);
  const AppearanceIcon = appearance.icon;
  let content: ReactNode;
  if (node.type === 'agent') {
    content = (
      <AgentNodeTabs
        node={node}
        spec={spec}
        variables={variables}
        agents={agents}
        {...(orgId === undefined ? {} : { orgId })}
        readOnly={readOnly}
        onChange={onChange}
      />
    );
  } else if (node.type === 'llm') {
    content = (
      <LlmNodeTabs
        node={node}
        spec={spec}
        variables={variables}
        {...(orgId === undefined ? {} : { orgId })}
        readOnly={readOnly}
        onChange={onChange}
      />
    );
  } else {
    content = (
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2"
        data-testid="workflow-node-inspector-scroll"
      >
        <fieldset disabled={readOnly} className="m-0 flex flex-col gap-2.5 border-0 p-0">
          <NodeLabelField node={node} onChange={onChange} />
          <NodePhaseField node={node} spec={spec} onChange={onChange} />
          <NodeRetryFields node={node} onChange={onChange} />
          <NodeOnErrorField node={node} onChange={onChange} />
          <NodeWorktreePolicyField node={node} onChange={onChange} />
          <div className="flex flex-col gap-2.5 border-border/60 border-t pt-2.5">
            <TypeFields
              node={node}
              variables={variables}
              workflowOptions={workflowOptions}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          </div>
        </fieldset>
      </div>
    );
  }
  let readOnlyBox: ReactNode = null;
  if (readOnlyNotice !== undefined) {
    readOnlyBox = readOnlyNotice;
  } else if (readOnly) {
    readOnlyBox = (
      <p
        className="mx-3 mt-2 shrink-0 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-700 leading-snug dark:text-amber-300"
        data-testid="workflow-node-readonly-notice"
      >
        This workflow is archived and read-only. Restore it before editing nodes.
      </p>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="workflow-node-inspector">
      <header className="flex shrink-0 items-start gap-2 border-border border-b px-3 py-2.5">
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg',
            appearance.iconWrap,
          )}
        >
          <AppearanceIcon className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="truncate font-medium text-[13px] leading-tight">
            {workflowNodeLabel(node)}
          </p>
          <p className="truncate pt-0.5 font-mono text-[10px] text-muted-foreground leading-tight">
            {node.id} · {appearance.label}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Delete node"
          title={deleteTitle ?? (readOnly ? 'Restore this workflow to edit' : 'Delete node')}
          className="text-muted-foreground hover:text-destructive"
          disabled={readOnly}
          onClick={() => setConfirmDeleteOpen(true)}
          data-testid="workflow-node-delete"
        >
          <Trash2Icon />
        </Button>
        {onClose === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="mt-0.5 -mr-1 shrink-0"
            aria-label="Close inspector"
            title="Close"
            data-testid="workflow-node-inspector-close"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        )}
      </header>
      {readOnlyBox}
      {issues.map((issue, index) => (
        <p
          key={`${index}-${issue.message}`}
          className={cn(
            'mx-3 mt-2 shrink-0 break-words rounded-md border px-2 py-1.5 text-[10px] leading-snug',
            issue.severity === 'warning'
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive',
          )}
        >
          {issue.message}
        </p>
      ))}
      {content}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent data-testid="workflow-node-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete node?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes “{workflowNodeLabel(node)}” from the graph and disconnects its edges.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="workflow-node-delete-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              data-testid="workflow-node-delete-confirm"
              onClick={() => {
                setConfirmDeleteOpen(false);
                onDelete();
              }}
            >
              Delete node
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function TypeFields({
  node,
  variables,
  workflowOptions,
  orgId,
  onChange,
}: {
  node: WorkflowNode;
  variables: readonly string[];
  workflowOptions: readonly WorkflowOption[];
  orgId?: string;
  onChange: (node: WorkflowNode) => void;
}) {
  switch (node.type) {
    case 'start':
      return (
        <p className="text-[11px] text-muted-foreground">
          Execution starts here. Connect the `out` handle to the first step.
        </p>
      );
    case 'end':
      return <EndFields node={node} onChange={onChange} />;
    case 'agent':
    case 'llm':
      return null;
    case 'decision':
      return (
        <DecisionFields
          node={node}
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      );
    case 'script':
      return <ScriptFields node={node} onChange={onChange} />;
    case 'transform':
      return <TransformFields node={node} variables={variables} onChange={onChange} />;
    case 'http':
      return <HttpFields node={node} onChange={onChange} />;
    case 'tool':
      return (
        <ToolFields node={node} {...(orgId === undefined ? {} : { orgId })} onChange={onChange} />
      );
    case 'branch':
      return <BranchFields node={node} variables={variables} onChange={onChange} />;
    case 'parallel':
      return <ParallelFields node={node} onChange={onChange} />;
    case 'foreach':
      return <ForeachFields node={node} variables={variables} onChange={onChange} />;
    case 'loop':
      return <LoopFields node={node} variables={variables} onChange={onChange} />;
    case 'subflow':
      return (
        <SubflowFields
          node={node}
          workflowOptions={workflowOptions}
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      );
    case 'human':
      return <HumanFields node={node} variables={variables} onChange={onChange} />;
    case 'wait':
      return <WaitFields node={node} variables={variables} onChange={onChange} />;
    case 'issueOp':
      return <IssueOpFields node={node} onChange={onChange} />;
    case 'notify':
      return <NotifyFields node={node} onChange={onChange} />;
    case 'note':
      return <NoteFields node={node} onChange={onChange} />;
    case 'fail':
      return <FailFields node={node} onChange={onChange} />;
  }
}

export { updateCommon } from './workflow-node-common-fields';
