import type { BoardFlow, BoardFlowMode } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { sortedStatuses } from '../model/board-columns';
import { type RuleEditorContext, SectionTitle, WarningRow } from './board-flow-panel-bits';
import { RuleRow } from './board-rule-row';

function overviewIntro(mode: BoardFlowMode): string {
  if (mode === 'flow') {
    return 'Cards move on settle through these edges. A ready pipeline has no warnings and every started column covers all four outcomes and its verdict branches. Click a column or an edge to edit its rules.';
  }
  return 'No settle edge carries set_status: cards move only by hand (issue_move). Declare run_settled edges to automate the flow.';
}

export function Overview({ flow, context }: { flow: BoardFlow; context: RuleEditorContext }) {
  const started = flow.nodes.filter((node) => node.category === 'started').length;
  const nonEdgeRules = context.ordered.filter((rule) => rule.trigger.type !== 'run_settled');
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
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            'rounded px-1.5 py-0 font-medium text-[10px] uppercase',
            flow.mode === 'flow' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
          )}
        >
          {flow.mode} mode
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {started}/{flow.nodes.length} started · {flow.edges.length} edges · {flow.warnings.length}{' '}
          warnings ·{' '}
          {flow.maxConcurrentRuns === null
            ? 'unlimited concurrent runs'
            : `${flow.maxConcurrentRuns} concurrent runs max`}
        </span>
      </div>
      <p className="text-[10px] text-muted-foreground leading-snug">{overviewIntro(flow.mode)}</p>
      {flow.warnings.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <SectionTitle>Warnings ({flow.warnings.length})</SectionTitle>
          {flow.warnings.map((warning, warningIndex) => (
            <WarningRow
              key={warningIndex}
              warning={warning}
              onClick={() => context.onWarning(warning)}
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
                onPatch={(patch) => context.editor.patchRule(rule, patch)}
                onRemove={() => context.editor.removeRule(rule)}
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
