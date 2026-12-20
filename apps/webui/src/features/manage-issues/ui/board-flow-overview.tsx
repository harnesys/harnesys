import type { BoardFlow, BoardFlowMode } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { sortedStatuses } from '../model/board-columns';
import { warningFixLabel } from '../model/board-flow-warning-fixes';
import { FlowLegend } from './board-flow-legend';
import { type RuleEditorContext, SectionTitle, WarningRow } from './board-flow-panel-bits';
import { ScriptStepsSection } from './board-flow-scripts';
import { WorkflowStepsSection } from './board-flow-workflows';
import { RuleRow } from './board-rule-row';

function overviewIntro(mode: BoardFlowMode): string {
  if (mode === 'flow') {
    return 'Cards move on settle through these edges. Click a column to edit its name, category, entry point, run limit, board order or rules; click an edge to edit its rule. Use Add column on the canvas to grow the board.';
  }
  return 'No settle edge carries set_status: cards move only by hand (issue_move). Declare run_settled edges to automate the flow. Columns are still edited by clicking them.';
}

export function Overview({ flow, context }: { flow: BoardFlow; context: RuleEditorContext }) {
  const nonEdgeRules = context.ordered.filter(
    (rule) =>
      rule.trigger.type !== 'run_settled' &&
      !(
        (rule.trigger.type === 'script_settled' || rule.trigger.type === 'workflow_settled') &&
        rule.trigger.statusKey !== undefined
      ),
  );
  const freeStatus = (statusKey: string) =>
    !context.ordered.some(
      (rule) =>
        rule.enabled &&
        rule.trigger.type === 'status_entered' &&
        rule.trigger.statusKey === statusKey &&
        rule.conditions.length === 0 &&
        rule.actions.some((action) => action.type === 'assign'),
    );
  const addRule = () => {
    const statuses = sortedStatuses(context.statuses);
    const free = statuses.find((status) => freeStatus(status.key));
    const statusKey = free?.key ?? statuses[0]?.key ?? '';
    context.editor.addRule({
      trigger: statusKey ? { type: 'status_entered', statusKey } : { type: 'issue_created' },
      conditions: [],
      actions: [{ type: 'assign', target: { kind: 'assignee-department-lead' } }],
      guards: [],
      position: context.ordered.length,
      enabled: statusKey === '' || free !== undefined,
    });
  };
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[10px] text-muted-foreground leading-snug">{overviewIntro(flow.mode)}</p>
      <FlowLegend />
      <ScriptStepsSection scripts={flow.scripts ?? []} context={context} />
      <WorkflowStepsSection workflows={flow.workflows ?? []} context={context} />
      {flow.warnings.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <SectionTitle>Warnings ({flow.warnings.length})</SectionTitle>
          {flow.warnings.map((warning, warningIndex) => (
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
      <div className="flex flex-col gap-1.5 border-t pt-2">
        <div className="flex items-center gap-1.5">
          <SectionTitle>Entry and event rules ({nonEdgeRules.length})</SectionTitle>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto h-6 gap-1 px-1.5 text-[10px]"
            title="Add a rule"
            onClick={addRule}
          >
            <PlusIcon aria-hidden="true" className="size-3" />
            Add rule
          </Button>
        </div>
        <span className="text-[10px] text-muted-foreground/70 leading-snug">
          These rules pick the column executor on entry or fire on other events; they are not edges
          on the canvas. Settle rules live on the edges — click one to edit it.
        </span>
        {nonEdgeRules.length === 0 ? (
          <span className="text-[10px] text-muted-foreground italic">
            No entry or event rules on this board yet.
          </span>
        ) : (
          <div className="flex flex-col gap-1.5">
            {nonEdgeRules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                index={context.ordered.indexOf(rule)}
                orgId={context.orgId}
                statuses={context.statuses}
                agents={context.agents}
                actors={context.actors}
                departments={context.departments}
                labels={context.labels}
                profiles={context.profiles}
                defaultProfileId={context.defaultProfileId}
                showTrigger
                initialOpen={false}
                saving={context.editor.pendingRuleIds.has(rule.id)}
                onPatch={(patch) => context.editor.patchRule(rule, patch)}
                onRemove={() => context.editor.removeRule(rule)}
                onDuplicate={() => context.editor.duplicateRule(rule, context.ordered)}
                onFocus={() => context.onRuleFocus(rule)}
                onMove={(delta) =>
                  context.editor.moveRule(context.ordered, nonEdgeRules, rule, delta)
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
