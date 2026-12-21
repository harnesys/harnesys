import type {
  AgentNode,
  GetWorkflowAgentStepExecutionResponse,
  WorkflowAgentExecutionAgent,
} from '@harnesys/contracts';
import { type ReactNode, useState } from 'react';
import {
  WorkflowKeyValue,
  WorkflowKeyValueList,
  WorkflowPanelSection,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import {
  agentInitial,
  formatAgentModel,
  formatAgentUsage,
  toolListDiffers,
} from '../model/agent-execution-format';
import { formatCacheTokens } from '../model/run-format';
import { useWorkflowAgentStepExecution } from '../model/use-agent-execution';
import { AgentLlmCalls, AgentToolCalls } from './agent-execution-calls';
import { WorkflowStepTranscriptDialog } from './workflow-step-transcript-dialog';

export interface WorkflowAgentExecutionSectionProps {
  orgId: string;
  runId: string;
  node: AgentNode;
  pathKey: string;
  attempt: number | null | undefined;
  active: boolean;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return 'Could not load agent execution.';
}

function ToolChips({ tools }: { tools: readonly string[] }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {tools.map((tool) => (
        <code
          key={tool}
          className="break-all rounded bg-muted px-1 py-0.5 font-mono text-[10px] leading-4"
        >
          {tool}
        </code>
      ))}
    </div>
  );
}

function AgentProfileCard({ agent }: { agent: WorkflowAgentExecutionAgent }) {
  return (
    <div className="flex min-w-0 items-start gap-2" data-testid="workflow-agent-card">
      <span
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-full font-medium text-xs',
          agent.color === null ? 'bg-muted text-muted-foreground' : 'text-white',
        )}
        style={agent.color === null ? undefined : { backgroundColor: agent.color }}
        aria-hidden="true"
        data-testid="workflow-agent-avatar"
      >
        {agentInitial(agent.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-sm" data-testid="workflow-agent-name">
          {agent.name ?? 'Unknown agent'}
        </p>
        {agent.role === null || agent.role.length === 0 ? null : (
          <p className="truncate text-muted-foreground text-xs" data-testid="workflow-agent-role">
            {agent.role}
          </p>
        )}
        {agent.found ? null : (
          <p
            className="mt-0.5 break-words text-[11px] text-destructive"
            data-testid="workflow-agent-missing"
          >
            Agent not found in this organization
            {agent.id.length > 0 ? ` (${agent.id})` : ''}.
          </p>
        )}
      </div>
    </div>
  );
}

function ModelFact({ node, agent }: { node: AgentNode; agent: WorkflowAgentExecutionAgent }) {
  const modelOverridden =
    (node.model !== undefined && node.model !== agent.model?.model) ||
    (node.effort !== undefined && node.effort !== agent.model?.effort);
  const nodeOverrideText = [
    node.model === undefined ? null : `model ${node.model}`,
    node.effort === undefined ? null : `effort ${node.effort}`,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <WorkflowKeyValue label="Model">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <span className="break-all" data-testid="workflow-agent-model">
            {formatAgentModel(agent.effectiveModel)}
          </span>
          {modelOverridden ? (
            <span
              className="rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground"
              title={nodeOverrideText}
              data-testid="workflow-agent-model-override"
            >
              node override
            </span>
          ) : null}
        </div>
        {modelOverridden ? (
          <span className="break-all font-mono text-[10px] text-muted-foreground">
            agent: {formatAgentModel(agent.model)}
          </span>
        ) : null}
      </div>
    </WorkflowKeyValue>
  );
}

function ToolsFact({ agent }: { agent: WorkflowAgentExecutionAgent }) {
  const declaredDiffers = toolListDiffers(agent.declaredTools, agent.effectiveTools);
  return (
    <WorkflowKeyValue label="Tools">
      <div className="flex min-w-0 flex-col gap-1">
        {agent.effectiveTools.length === 0 ? (
          <span className="text-muted-foreground text-xs">No effective tools</span>
        ) : (
          <div data-testid="workflow-agent-effective-tools">
            <ToolChips tools={agent.effectiveTools} />
          </div>
        )}
        {agent.nodeTools === null ? null : (
          <p
            className="break-words font-mono text-[10px] text-muted-foreground"
            data-testid="workflow-agent-node-tools"
          >
            node allowlist: {agent.nodeTools.length === 0 ? 'none' : agent.nodeTools.join(', ')}
          </p>
        )}
        {declaredDiffers ? (
          <details className="min-w-0 text-[11px]" data-testid="workflow-agent-declared-tools">
            <summary className="cursor-pointer text-muted-foreground">
              declared tools ({agent.declaredTools.length})
            </summary>
            <div className="mt-1">
              {agent.declaredTools.length === 0 ? (
                <span className="text-[10px] text-muted-foreground">none</span>
              ) : (
                <ToolChips tools={agent.declaredTools} />
              )}
            </div>
          </details>
        ) : null}
      </div>
    </WorkflowKeyValue>
  );
}

function AgentFacts({
  node,
  data,
}: {
  node: AgentNode;
  data: GetWorkflowAgentStepExecutionResponse;
}) {
  const { agent, usage } = data;
  const permissionEntries = Object.entries(agent.permissions);
  const hasCache = usage.cacheReadTokens > 0 || usage.cacheWriteTokens > 0;
  return (
    <WorkflowKeyValueList>
      <ModelFact node={node} agent={agent} />
      <ToolsFact agent={agent} />
      {agent.packs.length === 0 ? null : (
        <WorkflowKeyValue label="Packs">
          <div className="flex flex-wrap gap-1" data-testid="workflow-agent-packs">
            {agent.packs.map((pack) => (
              <code
                key={pack}
                className="break-all rounded bg-muted px-1 py-0.5 font-mono text-[10px] leading-4"
              >
                {pack}
              </code>
            ))}
          </div>
        </WorkflowKeyValue>
      )}
      {permissionEntries.length === 0 ? null : (
        <WorkflowKeyValue label="Permissions">
          <div
            className="flex min-w-0 flex-col gap-0.5 font-mono text-[10px]"
            data-testid="workflow-agent-permissions"
          >
            {permissionEntries.map(([key, value]) => (
              <span key={key} className="break-all">
                <span className="text-muted-foreground">{key}:</span> {value}
              </span>
            ))}
          </div>
        </WorkflowKeyValue>
      )}
      <WorkflowKeyValue label="Usage" mono>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span data-testid="workflow-agent-usage">{formatAgentUsage(usage)}</span>
          {hasCache ? (
            <span className="font-mono text-[10px] text-muted-foreground">
              cache {formatCacheTokens(usage.cacheReadTokens, usage.cacheWriteTokens)}
            </span>
          ) : null}
        </div>
      </WorkflowKeyValue>
    </WorkflowKeyValueList>
  );
}

function AgentExecutionBody({
  node,
  data,
  noExecution,
  onOpenTranscript,
}: {
  node: AgentNode;
  data: GetWorkflowAgentStepExecutionResponse;
  noExecution: boolean;
  onOpenTranscript: () => void;
}) {
  const finalText = data.transcript.finalText?.trim() ?? '';
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <AgentProfileCard agent={data.agent} />
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="w-fit"
        data-testid="workflow-agent-open-transcript"
        onClick={onOpenTranscript}
      >
        Open step transcript
      </Button>
      <AgentFacts node={node} data={data} />
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="workflow-agent-llm-calls">
        <p className="font-medium text-[11px] text-muted-foreground">
          LLM calls ({data.llmCalls.length})
        </p>
        <AgentLlmCalls
          calls={data.llmCalls}
          emptyLabel={noExecution ? 'No execution yet.' : 'No LLM calls recorded.'}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="workflow-agent-tool-calls">
        <p className="font-medium text-[11px] text-muted-foreground">
          Tool calls ({data.toolCalls.length})
        </p>
        <AgentToolCalls
          calls={data.toolCalls}
          emptyLabel={noExecution ? 'No execution yet.' : 'No tool calls.'}
        />
      </div>
      {finalText.length === 0 ? null : (
        <div className="flex min-w-0 flex-col gap-1" data-testid="workflow-agent-final-text">
          <p className="font-medium text-[11px] text-muted-foreground">Final answer</p>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-4">
            {data.transcript.finalText}
          </pre>
        </div>
      )}
    </div>
  );
}

export function WorkflowAgentExecutionSection({
  orgId,
  runId,
  node,
  pathKey,
  attempt,
  active,
}: WorkflowAgentExecutionSectionProps) {
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const hadAttempt = attempt !== null && attempt !== undefined && attempt > 0;
  const requestAttempt = hadAttempt && attempt !== null && attempt !== undefined ? attempt : 1;
  const query = useWorkflowAgentStepExecution({
    orgId,
    runId,
    pathKey,
    attempt: requestAttempt,
    active,
  });
  const data = query.data;
  const loading = query.isLoading && data === undefined;
  const error = query.error;
  const noExecution =
    !hadAttempt ||
    (data !== undefined &&
      data.transcript.status === null &&
      data.llmCalls.length === 0 &&
      data.toolCalls.length === 0);
  const nodeLabel = workflowNodeLabel(node);
  let content: ReactNode;
  if (data !== undefined) {
    content = (
      <AgentExecutionBody
        node={node}
        data={data}
        noExecution={noExecution}
        onOpenTranscript={() => setTranscriptOpen(true)}
      />
    );
  } else if (loading) {
    content = (
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        Loading agent execution…
      </p>
    );
  } else if (error !== null && error !== undefined) {
    content = <p className="break-words text-destructive text-xs">{errorMessage(error)}</p>;
  } else {
    content = <p className="text-muted-foreground text-xs">No execution recorded yet.</p>;
  }
  return (
    <div data-testid="run-inspector-agent-execution">
      <WorkflowPanelSection title="Agent execution">{content}</WorkflowPanelSection>
      <WorkflowStepTranscriptDialog
        open={transcriptOpen}
        onOpenChange={setTranscriptOpen}
        label={nodeLabel}
        runId={runId}
        pathKey={pathKey}
        attempt={requestAttempt}
        data={data}
        loading={query.isLoading}
        error={error}
      />
    </div>
  );
}
