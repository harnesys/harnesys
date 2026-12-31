import type { LlmNode, WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import {
  GaugeIcon,
  type LucideIcon,
  MessageSquareTextIcon,
  Settings2Icon,
  SlidersHorizontalIcon,
  WrenchIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { SchemaInspectorField } from './workflow-inspector-data-fields';
import {
  ExpressionInspectorField,
  InspectorSection,
  NumberInspectorField,
} from './workflow-inspector-fields';
import { LlmModelFields } from './workflow-llm-model-fields';
import { LlmToolsFields } from './workflow-llm-tools-fields';
import {
  NodeLabelField,
  NodeOnErrorField,
  NodePhaseField,
  NodeRetryFields,
} from './workflow-node-common-fields';

type LlmTab = 'general' | 'prompt' | 'model' | 'tools' | 'limits';

const LLM_TABS: ReadonlyArray<{ value: LlmTab; label: string; icon: LucideIcon }> = [
  { value: 'general', label: 'General', icon: Settings2Icon },
  { value: 'prompt', label: 'Prompt', icon: MessageSquareTextIcon },
  { value: 'model', label: 'Model', icon: SlidersHorizontalIcon },
  { value: 'tools', label: 'Tools', icon: WrenchIcon },
  { value: 'limits', label: 'Limits', icon: GaugeIcon },
];

function isLlmTab(value: string): value is LlmTab {
  return LLM_TABS.some((tab) => tab.value === value);
}

export function LlmNodeTabs({
  node,
  spec,
  variables,
  orgId,
  readOnly = false,
  onChange,
}: {
  node: LlmNode;
  spec: WorkflowSpec;
  variables: readonly string[];
  orgId?: string;
  readOnly?: boolean;
  onChange: (node: WorkflowNode) => void;
}) {
  const [tab, setTab] = useState<LlmTab>('general');
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (typeof value === 'string' && isLlmTab(value)) {
          setTab(value);
        }
      }}
      className="min-h-0 flex-1 gap-0"
    >
      <div className="flex shrink-0 items-center px-2.5 pt-2">
        <TabsList aria-label="LLM node sections" className="w-full">
          {LLM_TABS.map((entry) => (
            <Tooltip key={entry.value}>
              <TooltipTrigger
                render={
                  <TabsTrigger
                    value={entry.value}
                    aria-label={entry.label}
                    className="min-w-0 flex-1 px-1"
                    data-testid={`wf-llm-tab-${entry.value}`}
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
            <div
              className="rounded-lg border border-border/60 bg-muted/25 px-2 py-2 text-[10px] text-muted-foreground leading-snug"
              data-testid="wf-node-llm-summary"
            >
              Runs a direct chat-model call without an agent or hidden thread. Optional tools loop
              until the model sends a final answer.
            </div>
            <InspectorSection label="Node">
              <NodeLabelField node={node} onChange={onChange} />
              <NodePhaseField node={node} spec={spec} onChange={onChange} />
            </InspectorSection>
          </TabsContent>
          <TabsContent value="prompt" className="flex flex-col gap-4">
            <ExpressionInspectorField
              id="wf-node-llm-prompt"
              label="Prompt"
              value={node.prompt}
              multiline
              rows={8}
              variables={variables}
              description="Template rendered as the user message for this model call. Available variables are listed below."
              onChange={(value) => onChange({ ...node, prompt: value })}
            />
            <SchemaInspectorField
              id="wf-node-llm-output-schema"
              label="Output schema"
              value={node.outputSchema}
              description="Optional JSON Schema draft 2020-12. With a schema the step returns the structured object; without it the step returns plain text."
              onChange={(value) =>
                onChange(
                  value === undefined
                    ? (() => {
                        const { outputSchema: _schema, ...rest } = node;
                        return rest as WorkflowNode;
                      })()
                    : { ...node, outputSchema: value },
                )
              }
            />
          </TabsContent>
          <TabsContent value="model">
            <LlmModelFields
              node={node}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          </TabsContent>
          <TabsContent value="tools">
            <LlmToolsFields
              node={node}
              {...(orgId === undefined ? {} : { orgId })}
              onChange={onChange}
            />
          </TabsContent>
          <TabsContent value="limits" className="flex flex-col gap-4">
            <InspectorSection label="Execution">
              <NodeRetryFields node={node} onChange={onChange} />
              <NodeOnErrorField node={node} onChange={onChange} />
            </InspectorSection>
            <InspectorSection label="Model calls">
              <NumberInspectorField
                id="wf-node-llm-max-tool-steps"
                label="Max tool steps"
                value={node.maxToolSteps}
                min={1}
                max={50}
                placeholder="8"
                description="Maximum model calls when tools are selected (default 8). The final call must answer without calling more tools."
                onChange={(value) => {
                  if (value === undefined) {
                    const { maxToolSteps: _steps, ...rest } = node;
                    onChange(rest as WorkflowNode);
                    return;
                  }
                  onChange({ ...node, maxToolSteps: value });
                }}
              />
            </InspectorSection>
          </TabsContent>
        </fieldset>
      </div>
    </Tabs>
  );
}
