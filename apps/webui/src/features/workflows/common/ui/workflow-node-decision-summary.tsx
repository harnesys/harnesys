import type { WorkflowNode } from '@harnesys/contracts';

export function WorkflowNodeDecisionSummary({ node }: { node: WorkflowNode }) {
  if (node.type !== 'decision') {
    return null;
  }
  const questions = Object.keys(node.questions).length;
  const model =
    node.model === undefined ? 'default model' : `${node.model.provider}/${node.model.model}`;
  return (
    <div
      className="flex items-center gap-1 border-border/50 border-t px-2.5 py-1 text-[9px] text-muted-foreground"
      data-testid={`workflow-node-decision-summary-${node.id}`}
    >
      <span>
        {questions} {questions === 1 ? 'question' : 'questions'}
      </span>
      <span className="ml-auto min-w-0 truncate pl-1 font-mono">{model}</span>
    </div>
  );
}
