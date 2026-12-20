import type { BoardFlow, BoardFlowEdge, BoardRule } from '@harnesys/contracts';
import { ArrowLeftIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  scriptTouchesRule,
  warningTouchesRule,
  workflowTouchesRule,
} from '../model/board-flow';
import { warningFixLabel } from '../model/board-flow-warning-fixes';
import { assignTargetLabel } from '../model/rule-targets';
import { runSettledOutcomeLabel } from '../model/run-settled-outcomes';
import { type RuleEditorContext, SectionTitle, WarningRow } from './board-flow-panel-bits';
import { ScriptStepsSection } from './board-flow-scripts';
import { WorkflowStepsSection } from './board-flow-workflows';
import { RuleRow } from './board-rule-row';

function edgeBranchText(edge: BoardFlowEdge): string {
  if (edge.noVerdict) {
    return 'no verdict';
  }
  return edge.verdicts === null ? 'any verdict' : `verdicts: ${edge.verdicts.join(', ')}`;
}

function edgeTargetLabel(edge: BoardFlowEdge, context: RuleEditorContext): string {
  const labelOf = (key: string) =>
    context.statuses.find((status) => status.key === key)?.label ?? key;
  if (edge.toStatusKey === null) {
    return edge.fromStatusKey === null
      ? 'retry in place'
      : `${labelOf(edge.fromStatusKey)} (retry in place)`;
  }
  return labelOf(edge.toStatusKey);
}

function edgeSourceLabel(edge: BoardFlowEdge, context: RuleEditorContext): string {
  if (edge.fromStatusKey === null) {
    return 'Any column (global edge)';
  }
  return (
    context.statuses.find((status) => status.key === edge.fromStatusKey)?.label ??
    edge.fromStatusKey
  );
}

export function EdgeDetails({
  edge,
  rule,
  flow,
  context,
}: {
  edge: BoardFlowEdge | undefined;
  rule: BoardRule;
  flow: BoardFlow;
  context: RuleEditorContext;
}) {
  const relatedWarnings = flow.warnings.filter((warning) => warningTouchesRule(warning, rule.id));
  const relatedScripts = (flow.scripts ?? []).filter((script) =>
    scriptTouchesRule(script, rule.id),
  );
  const relatedWorkflows = (flow.workflows ?? []).filter((workflow) =>
    workflowTouchesRule(workflow, rule.id),
  );
  const index = context.ordered.indexOf(rule);
  return (
    <div className="flex flex-col gap-2.5">
      {edge === undefined ? (
        <span className="text-[10px] text-muted-foreground">
          {rule.trigger.type === 'run_settled'
            ? 'This rule no longer draws an edge on the canvas; edit it here or change its trigger back to a run settles event to put it back on the graph.'
            : 'This rule is not drawn as a run-settle edge on the canvas; edit it here.'}
        </span>
      ) : (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-foreground text-sm">
            {edgeSourceLabel(edge, context)} → {edgeTargetLabel(edge, context)}
          </span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {[
              edge.outcomes.map(runSettledOutcomeLabel).join(', '),
              edgeBranchText(edge),
              edge.enabled ? null : 'disabled',
            ]
              .filter((part) => part !== null)
              .join(' · ')}
          </span>
        </div>
      )}
      {edge?.assignTarget === null || edge?.assignTarget === undefined ? null : (
        <span className="text-[11px] text-muted-foreground">
          Assigns{' '}
          <span className="font-medium text-foreground">
            {assignTargetLabel(edge.assignTarget, context.actors, context.departments)}
          </span>
        </span>
      )}
      <RuleRow
        key={rule.id}
        rule={rule}
        index={index === -1 ? 0 : index}
        orgId={context.orgId}
        statuses={context.statuses}
        agents={context.agents}
        actors={context.actors}
        departments={context.departments}
        labels={context.labels}
        profiles={context.profiles}
        defaultProfileId={context.defaultProfileId}
        showTrigger
        initialOpen
        saving={context.editor.pendingRuleIds.has(rule.id)}
        onPatch={(patch) => context.editor.patchRule(rule, patch)}
        onRemove={() => context.editor.removeRule(rule)}
        onDuplicate={() => context.editor.duplicateRule(rule, context.ordered)}
        onFocus={() => context.onRuleFocus(rule)}
        onMove={(delta) => context.editor.moveRule(context.ordered, context.ordered, rule, delta)}
      />
      <ScriptStepsSection scripts={relatedScripts} context={context} />
      <WorkflowStepsSection workflows={relatedWorkflows} context={context} />
      {relatedWarnings.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t pt-2">
          <SectionTitle>Warnings</SectionTitle>
          {relatedWarnings.map((warning, warningIndex) => (
            <WarningRow
              key={warningIndex}
              warning={warning}
              onClick={() => context.onWarning(warning)}
              action={
                warningFixLabel(warning) === null
                  ? undefined
                  : {
                      label: warningFixLabel(warning) ?? '',
                      onClick: () => context.onWarningFix(warning),
                    }
              }
            />
          ))}
        </div>
      ) : null}
      {edge?.fromStatusKey === null || edge?.fromStatusKey === undefined ? null : (
        <Button
          size="sm"
          variant="ghost"
          className="w-fit gap-1.5 self-start px-1.5"
          onClick={() => context.onSelect({ kind: 'node', id: edge.fromStatusKey ?? '' })}
        >
          <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
          Open source column
        </Button>
      )}
    </div>
  );
}
