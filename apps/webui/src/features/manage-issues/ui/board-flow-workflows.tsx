import type {
  BoardFlowWorkflow,
  BoardFlowWorkflowBranch,
  ScriptPhase,
} from '@harnesys/contracts';
import { assignTargetLabel } from '../model/rule-targets';
import { runSettledOutcomeLabel } from '../model/run-settled-outcomes';
import { type RuleEditorContext, SectionTitle } from './board-flow-panel-bits';

function phaseLabel(phase: ScriptPhase): string {
  return phase === 'effect' ? 'Side effect' : 'Gate';
}

function statusLabel(context: RuleEditorContext, statusKey: string): string {
  return context.statuses.find((status) => status.key === statusKey)?.label ?? statusKey;
}

function branchVerdictText(branch: BoardFlowWorkflowBranch): string {
  if (branch.noVerdict) {
    return 'no verdict';
  }
  return branch.verdicts === null ? 'any verdict' : `verdicts: ${branch.verdicts.join(', ')}`;
}

function branchSourceLabel(branch: BoardFlowWorkflowBranch, context: RuleEditorContext): string {
  return branch.fromStatusKey === null ? 'Any column' : statusLabel(context, branch.fromStatusKey);
}

function branchTargetLabel(branch: BoardFlowWorkflowBranch, context: RuleEditorContext): string {
  if (branch.toStatusKey === null) {
    return branch.fromStatusKey === null
      ? 'retry in place'
      : `${statusLabel(context, branch.fromStatusKey)} (retry in place)`;
  }
  return statusLabel(context, branch.toStatusKey);
}

function ruleLabel(ruleId: string, context: RuleEditorContext): string {
  const index = context.ordered.findIndex((rule) => rule.id === ruleId);
  if (index === -1) {
    return 'Removed rule';
  }
  const rule = context.ordered[index];
  return rule?.name ?? `Rule #${index + 1}`;
}

export function WorkflowStepsSection({
  workflows,
  context,
  title = 'Workflow steps',
}: {
  workflows: BoardFlowWorkflow[];
  context: RuleEditorContext;
  title?: string;
}) {
  if (workflows.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5 border-t pt-2">
      <SectionTitle>
        {title} ({workflows.length})
      </SectionTitle>
      <div className="flex flex-col gap-1.5">
        {workflows.map((workflow, index) => (
          <div
            key={`${workflow.ruleId}-${workflow.step}-${index}`}
            className="flex flex-col gap-1 rounded-lg border border-border/60 bg-card/40 p-2"
            data-testid={`board-flow-workflow-${workflow.step}`}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-medium font-mono text-[11px] text-foreground">
                {workflow.step}
              </span>
              <span className="rounded bg-muted px-1.5 py-0 text-[9px] text-muted-foreground uppercase">
                {phaseLabel(workflow.phase)}
              </span>
              {workflow.enabled ? null : (
                <span className="rounded bg-muted px-1.5 py-0 font-medium text-[9px] text-muted-foreground uppercase">
                  Off
                </span>
              )}
            </div>
            <code className="break-all rounded bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              {workflow.workflowName ?? workflow.workflowId}
              {workflow.workflowVersion === null ? '' : ` · v${workflow.workflowVersion}`}
            </code>
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
              <span>
                {workflow.statusKey === null
                  ? 'Any column'
                  : statusLabel(context, workflow.statusKey)}
              </span>
              <span>
                {workflow.verdicts.length > 0
                  ? `verdicts: ${workflow.verdicts.join(', ')}`
                  : 'no verdict tokens'}
              </span>
            </div>
            {workflow.branches.length === 0 ? (
              <span className="text-[10px] text-muted-foreground italic">
                No workflow_settled branches yet.
              </span>
            ) : (
              <div className="flex flex-col gap-0.5">
                {workflow.branches.map((branch, branchIndex) => (
                  <div
                    key={`${branch.ruleId}-${branchIndex}`}
                    className="flex flex-wrap items-baseline gap-x-1 text-[10px] text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">
                      {ruleLabel(branch.ruleId, context)}
                    </span>
                    {branch.enabled ? null : <span className="text-muted-foreground">(off)</span>}
                    <span>{branch.outcomes.map(runSettledOutcomeLabel).join(', ')}</span>
                    <span>· {branchVerdictText(branch)}</span>
                    <span>
                      · {branchSourceLabel(branch, context)} → {branchTargetLabel(branch, context)}
                    </span>
                    {branch.assignTarget === null ? null : (
                      <span>
                        · assigns{' '}
                        {assignTargetLabel(
                          branch.assignTarget,
                          context.actors,
                          context.departments,
                        )}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
