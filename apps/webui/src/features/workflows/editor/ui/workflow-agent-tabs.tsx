import type { AgentNode, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import {
  BrainIcon,
  GaugeIcon,
  type LucideIcon,
  MessageSquareTextIcon,
  Settings2Icon,
  WrenchIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import type { WorkflowAgentOption } from '../model/workflow-editor-types';
import { AgentGeneralFields, AgentPromptFields } from './workflow-agent-fields';
import { AgentModelFields, useWorkflowNodeAgent } from './workflow-agent-model-fields';
import { AgentLimitsFields, AgentToolsFields } from './workflow-agent-tools-fields';
import { InspectorSection } from './workflow-inspector-fields';
import {
  NodeLabelField,
  NodeOnErrorField,
  NodePhaseField,
  NodeRetryFields,
  NodeWorktreePolicyField,
} from './workflow-node-common-fields';
import { WorkspaceInspectorField } from './workflow-workspace-field';

type AgentTab = 'general' | 'prompt' | 'model' | 'tools' | 'limits';

const AGENT_TABS: ReadonlyArray<{ value: AgentTab; label: string; icon: LucideIcon }> = [
  { value: 'general', label: 'General', icon: Settings2Icon },
  { value: 'prompt', label: 'Prompt', icon: MessageSquareTextIcon },
  { value: 'model', label: 'Model', icon: BrainIcon },
  { value: 'tools', label: 'Tools', icon: WrenchIcon },
  { value: 'limits', label: 'Limits', icon: GaugeIcon },
];

function isAgentTab(value: string): value is AgentTab {
  return AGENT_TABS.some((tab) => tab.value === value);
}

export function AgentNodeTabs({
  node,
  spec,
  variables,
  agents,
  orgId,
  readOnly = false,
  onChange,
}: {
  node: AgentNode;
  spec: WorkflowSpec;
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  orgId?: string;
  readOnly?: boolean;
  onChange: (node: WorkflowNode) => void;
}) {
  const [tab, setTab] = useState<AgentTab>('general');
  const agent = useWorkflowNodeAgent(orgId, node.agentId);
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (typeof value === 'string' && isAgentTab(value)) {
          setTab(value);
        }
      }}
      className="min-h-0 flex-1 gap-0"
    >
      <div className="flex shrink-0 items-center px-2.5 pt-2">
        <TabsList aria-label="Agent node sections" className="w-full">
          {AGENT_TABS.map((entry) => (
            <Tooltip key={entry.value}>
              <TooltipTrigger
                render={
                  <TabsTrigger
                    value={entry.value}
                    aria-label={entry.label}
                    className="min-w-0 flex-1 px-1"
                    data-testid={`wf-agent-tab-${entry.value}`}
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
          <TabsContent value="general" className="flex flex-col gap-4">
            <AgentGeneralFields
              node={node}
              agents={agents}
              agent={agent}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
            <InspectorSection label="Node">
              <NodeLabelField node={node} onChange={onChange} />
              <NodePhaseField node={node} spec={spec} onChange={onChange} />
            </InspectorSection>
            <InspectorSection label="Workspace">
              <WorkspaceInspectorField
                value={node.workspace}
                onChange={(value) => onChange({ ...node, workspace: value })}
              />
              <NodeWorktreePolicyField node={node} onChange={onChange} />
            </InspectorSection>
          </TabsContent>
          <TabsContent value="prompt">
            <AgentPromptFields
              node={node}
              variables={variables}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          </TabsContent>
          <TabsContent value="model">
            <AgentModelFields node={node} agent={agent} orgId={orgId} onChange={onChange} />
          </TabsContent>
          <TabsContent value="tools">
            <AgentToolsFields node={node} agent={agent} orgId={orgId} onChange={onChange} />
          </TabsContent>
          <TabsContent value="limits" className="flex flex-col gap-4">
            <InspectorSection label="Execution">
              <NodeRetryFields node={node} onChange={onChange} />
              <NodeOnErrorField node={node} onChange={onChange} />
            </InspectorSection>
            <AgentLimitsFields node={node} onChange={onChange} />
          </TabsContent>
        </fieldset>
      </div>
    </Tabs>
  );
}
