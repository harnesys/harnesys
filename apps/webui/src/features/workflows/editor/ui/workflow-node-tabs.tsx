import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import {
  BracesIcon,
  FolderIcon,
  GaugeIcon,
  GlobeIcon,
  ListChecksIcon,
  type LucideIcon,
  Settings2Icon,
  TerminalIcon,
  WrenchIcon,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import type { WorkflowOption } from '../model/workflow-editor-types';
import { BranchFields, ForeachFields, LoopFields, ParallelFields } from './workflow-control-fields';
import { DecisionGeneralFields, DecisionQuestionsFields } from './workflow-decision-fields';
import { InspectorSection } from './workflow-inspector-fields';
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
  HttpGeneralFields,
  HttpOutputFields,
  HttpPayloadFields,
  IssueOpFields,
  NoteFields,
  NotifyFields,
} from './workflow-output-fields';
import {
  HumanFields,
  ScriptDataFields,
  ScriptEnvironmentFields,
  ScriptGeneralFields,
  TransformDataFields,
  TransformGeneralFields,
  WaitFields,
} from './workflow-step-fields';
import { SubflowFields } from './workflow-subflow-fields';
import { ToolFields } from './workflow-tool-fields';

export interface NodeInspectorTab {
  value: string;
  label: string;
  icon: LucideIcon;
  content: ReactNode;
}

const GENERAL_TAB = { value: 'general', label: 'General', icon: Settings2Icon } as const;
const LIMITS_TAB = { value: 'limits', label: 'Limits', icon: GaugeIcon } as const;

function nodeExecutionTab(
  node: WorkflowNode,
  onChange: (node: WorkflowNode) => void,
): NodeInspectorTab {
  return {
    ...LIMITS_TAB,
    content: (
      <InspectorSection label="Execution">
        <NodeRetryFields node={node} onChange={onChange} />
        <NodeOnErrorField node={node} onChange={onChange} />
        <NodeWorktreePolicyField node={node} onChange={onChange} />
      </InspectorSection>
    ),
  };
}

export function nodeInspectorTabs(input: {
  node: WorkflowNode;
  spec: WorkflowSpec;
  variables: readonly string[];
  workflowOptions: readonly WorkflowOption[];
  orgId?: string;
  onChange: (node: WorkflowNode) => void;
}): NodeInspectorTab[] {
  const { node, spec, variables, workflowOptions, orgId, onChange } = input;
  const general = (
    <InspectorSection label="Node">
      <NodeLabelField node={node} onChange={onChange} />
      <NodePhaseField node={node} spec={spec} onChange={onChange} />
    </InspectorSection>
  );
  const generalTab: NodeInspectorTab = {
    ...GENERAL_TAB,
    content: (
      <>
        {general}
        <NodeTypeGeneralFields
          node={node}
          variables={variables}
          workflowOptions={workflowOptions}
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      </>
    ),
  };
  const limitsTab = nodeExecutionTab(node, onChange);
  switch (node.type) {
    case 'decision':
      return [
        generalTab,
        {
          value: 'questions',
          label: 'Questions',
          icon: ListChecksIcon,
          content: <DecisionQuestionsFields node={node} onChange={onChange} />,
        },
        limitsTab,
      ];
    case 'script':
      return [
        generalTab,
        {
          value: 'environment',
          label: 'Environment',
          icon: TerminalIcon,
          content: <ScriptEnvironmentFields node={node} onChange={onChange} />,
        },
        {
          value: 'data',
          label: 'Data',
          icon: BracesIcon,
          content: <ScriptDataFields node={node} onChange={onChange} />,
        },
        limitsTab,
      ];
    case 'transform':
      return [
        generalTab,
        {
          value: 'data',
          label: 'Data',
          icon: BracesIcon,
          content: <TransformDataFields node={node} onChange={onChange} />,
        },
        limitsTab,
      ];
    case 'http':
      return [
        generalTab,
        {
          value: 'payload',
          label: 'Payload',
          icon: GlobeIcon,
          content: <HttpPayloadFields node={node} onChange={onChange} />,
        },
        {
          value: 'output',
          label: 'Output',
          icon: BracesIcon,
          content: <HttpOutputFields node={node} onChange={onChange} />,
        },
        limitsTab,
      ];
    case 'tool':
      return [
        generalTab,
        {
          value: 'parameters',
          label: 'Parameters',
          icon: WrenchIcon,
          content: (
            <ToolFields
              node={node}
              section="parameters"
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          ),
        },
        limitsTab,
      ];
    case 'subflow':
      return [
        generalTab,
        {
          value: 'inputs',
          label: 'Inputs',
          icon: BracesIcon,
          content: (
            <SubflowFields
              node={node}
              section="inputs"
              workflowOptions={workflowOptions}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          ),
        },
        limitsTab,
      ];
    case 'foreach':
      return [
        generalTab,
        {
          value: 'workspace',
          label: 'Workspace',
          icon: FolderIcon,
          content: (
            <ForeachFields
              node={node}
              variables={variables}
              section="workspace"
              onChange={onChange}
            />
          ),
        },
        limitsTab,
      ];
    default:
      return [generalTab, limitsTab];
  }
}

function NodeTypeGeneralFields(input: {
  node: WorkflowNode;
  variables: readonly string[];
  workflowOptions: readonly WorkflowOption[];
  orgId?: string;
  onChange: (node: WorkflowNode) => void;
}) {
  const { node, variables, workflowOptions, orgId, onChange } = input;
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
        <DecisionGeneralFields
          node={node}
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      );
    case 'script':
      return <ScriptGeneralFields node={node} onChange={onChange} />;
    case 'transform':
      return <TransformGeneralFields node={node} variables={variables} onChange={onChange} />;
    case 'human':
      return <HumanFields node={node} variables={variables} onChange={onChange} />;
    case 'wait':
      return <WaitFields node={node} variables={variables} onChange={onChange} />;
    case 'http':
      return <HttpGeneralFields node={node} onChange={onChange} />;
    case 'tool':
      return (
        <ToolFields
          node={node}
          section="tool"
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      );
    case 'branch':
      return <BranchFields node={node} variables={variables} onChange={onChange} />;
    case 'parallel':
      return <ParallelFields node={node} onChange={onChange} />;
    case 'foreach':
      return (
        <ForeachFields node={node} variables={variables} section="general" onChange={onChange} />
      );
    case 'loop':
      return <LoopFields node={node} variables={variables} onChange={onChange} />;
    case 'subflow':
      return (
        <SubflowFields
          node={node}
          workflowOptions={workflowOptions}
          section="target"
          {...(orgId === undefined ? {} : { orgId })}
          onChange={onChange}
        />
      );
    case 'issueOp':
      return <IssueOpFields node={node} onChange={onChange} />;
    case 'notify':
      return <NotifyFields node={node} onChange={onChange} />;
    case 'note':
      return <NoteFields node={node} onChange={onChange} />;
    case 'fail':
      return <FailFields node={node} onChange={onChange} />;
    default:
      return null;
  }
}

export function NodeInspectorTabs({
  nodeId,
  tabs,
  readOnly,
}: {
  nodeId: string;
  tabs: readonly NodeInspectorTab[];
  readOnly: boolean;
}) {
  const [tab, setTab] = useState(tabs[0]?.value ?? 'general');
  const active = tabs.some((entry) => entry.value === tab) ? tab : (tabs[0]?.value ?? 'general');
  return (
    <Tabs
      value={active}
      onValueChange={(value) => {
        if (typeof value === 'string' && tabs.some((entry) => entry.value === value)) {
          setTab(value);
        }
      }}
      className="min-h-0 flex-1 gap-0"
    >
      <div className="flex shrink-0 items-center px-2.5 pt-2">
        <TabsList aria-label="Node sections" className="w-full">
          {tabs.map((entry) => (
            <Tooltip key={entry.value}>
              <TooltipTrigger
                render={
                  <TabsTrigger
                    value={entry.value}
                    aria-label={entry.label}
                    className="min-w-0 flex-1 px-1"
                    data-testid={`wf-node-tab-${nodeId}-${entry.value}`}
                  />
                }
              >
                <entry.icon className="size-4" />
              </TooltipTrigger>
              <TooltipContent side="bottom">{entry.label}</TooltipContent>
            </Tooltip>
          ))}
        </TabsList>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-2.5 pb-4"
        data-testid="workflow-node-inspector-scroll"
      >
        <fieldset disabled={readOnly} className="m-0 flex min-w-0 flex-col gap-0 border-0 p-0">
          {tabs.map((entry) => (
            <TabsContent key={entry.value} value={entry.value} className="flex flex-col gap-4">
              {entry.content}
            </TabsContent>
          ))}
        </fieldset>
      </div>
    </Tabs>
  );
}
