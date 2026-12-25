import type { GetWorkflowLlmStepExecutionResponse, LlmNode } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import {
  WorkflowKeyValue,
  WorkflowKeyValueList,
  WorkflowPanelSection,
} from '@/features/workflows/common';
import { Spinner } from '@/shared/ui/spinner';
import { formatAgentModel, formatAgentUsage } from '../model/agent-execution-format';
import { useWorkflowLlmStepExecution } from '../model/use-workflow-llm-execution';
import { AgentLlmCalls, AgentToolCalls } from './agent-execution-calls';

export interface WorkflowLlmExecutionSectionProps {
  orgId: string;
  runId: string;
  node: LlmNode;
  pathKey: string;
  attempt: number | null | undefined;
  active: boolean;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return 'Could not load LLM execution.';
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

function PreBlock({ text }: { text: string }) {
  return (
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-4">
      {text}
    </pre>
  );
}

function LlmFacts({ node, data }: { node: LlmNode; data: GetWorkflowLlmStepExecutionResponse }) {
  const tools = node.tools ?? [];
  return (
    <WorkflowKeyValueList>
      <WorkflowKeyValue label="Model">
        <span className="break-all" data-testid="workflow-llm-model">
          {formatAgentModel(data.model)}
        </span>
      </WorkflowKeyValue>
      <WorkflowKeyValue label="Tools">
        {tools.length === 0 ? (
          <span className="text-muted-foreground text-xs">No tools</span>
        ) : (
          <div data-testid="workflow-llm-tools">
            <ToolChips tools={tools} />
          </div>
        )}
      </WorkflowKeyValue>
      <WorkflowKeyValue label="Usage" mono>
        <span data-testid="workflow-llm-usage">{formatAgentUsage(data.usage)}</span>
      </WorkflowKeyValue>
    </WorkflowKeyValueList>
  );
}

function LlmExecutionBody({
  node,
  data,
}: {
  node: LlmNode;
  data: GetWorkflowLlmStepExecutionResponse;
}) {
  const prompt = data.prompt?.trim() ?? '';
  const finalText = data.finalText?.trim() ?? '';
  const calls = data.llmCalls;
  const toolCalls = data.toolCalls;
  const noCalls = calls.length === 0 && toolCalls.length === 0;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <LlmFacts node={node} data={data} />
      {prompt.length === 0 ? null : (
        <div className="flex min-w-0 flex-col gap-1" data-testid="workflow-llm-prompt">
          <p className="font-medium text-[11px] text-muted-foreground">Rendered prompt</p>
          <PreBlock text={prompt} />
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="workflow-llm-llm-calls">
        <p className="font-medium text-[11px] text-muted-foreground">
          Model calls ({calls.length})
        </p>
        <AgentLlmCalls
          calls={calls}
          emptyLabel={noCalls ? 'No model calls recorded.' : 'No model calls recorded.'}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="workflow-llm-tool-calls">
        <p className="font-medium text-[11px] text-muted-foreground">
          Tool calls ({toolCalls.length})
        </p>
        <AgentToolCalls calls={toolCalls} emptyLabel="No tool calls." />
      </div>
      {finalText.length === 0 ? null : (
        <div className="flex min-w-0 flex-col gap-1" data-testid="workflow-llm-final-text">
          <p className="font-medium text-[11px] text-muted-foreground">Final answer</p>
          <PreBlock text={finalText} />
        </div>
      )}
    </div>
  );
}

export function WorkflowLlmExecutionSection({
  orgId,
  runId,
  node,
  pathKey,
  attempt,
  active,
}: WorkflowLlmExecutionSectionProps) {
  const hadAttempt = attempt !== null && attempt !== undefined && attempt > 0;
  const requestAttempt = hadAttempt && attempt !== null && attempt !== undefined ? attempt : 1;
  const query = useWorkflowLlmStepExecution({
    orgId,
    runId,
    pathKey,
    attempt: requestAttempt,
    active,
  });
  const data = query.data;
  const loading = query.isLoading && data === undefined;
  let content: ReactNode;
  if (data !== undefined) {
    content = <LlmExecutionBody node={node} data={data} />;
  } else if (loading) {
    content = (
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        Loading LLM execution…
      </p>
    );
  } else if (query.error !== null) {
    content = <p className="break-words text-destructive text-xs">{errorMessage(query.error)}</p>;
  } else {
    content = <p className="text-muted-foreground text-xs">No execution recorded yet.</p>;
  }
  return (
    <div data-testid="run-inspector-llm-execution">
      <WorkflowPanelSection title="Model timeline">{content}</WorkflowPanelSection>
    </div>
  );
}
