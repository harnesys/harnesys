import type { WorkflowNode } from '@harnesys/contracts';

export function WorkflowNodeLlmSummary({ node }: { node: WorkflowNode }) {
  if (node.type !== 'llm') {
    return null;
  }
  const toolCount = node.tools?.length ?? 0;
  const model = node.model ?? 'default model';
  return (
    <div
      className="flex items-center gap-1 border-border/50 border-t px-2.5 py-1 text-[9px] text-muted-foreground"
      data-testid={`workflow-node-llm-summary-${node.id}`}
    >
      <span>
        {toolCount === 0 ? 'no tools' : `${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`}
      </span>
      <span className="ml-auto min-w-0 truncate pl-1 font-mono">{model}</span>
    </div>
  );
}
