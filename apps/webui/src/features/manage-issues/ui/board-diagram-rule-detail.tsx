import type { ReactNode } from 'react';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import type { BoardGraphEdge } from '../model/board-graph';
import { describeAction, describeCondition } from '../model/rule-summary';
import { guardText, type RuleContext, RuleSummaryLine, ruleName } from './board-diagram-rule-info';

export function BoardDiagramRuleDetail({
  edge,
  context,
}: {
  edge: BoardGraphEdge;
  context: RuleContext;
}) {
  const rule = edge.rule;
  const fromLabel = statusLabel(edge.fromStatusKey, context);
  const toLabel = statusLabel(edge.toStatusKey, context);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
      <SheetHeader className="p-0">
        <SheetTitle className="wrap-break-word">{ruleName(rule)}</SheetTitle>
        <SheetDescription>
          {fromLabel} → {toLabel}
          {edge.isBackEdge ? ' (return)' : ''}
        </SheetDescription>
      </SheetHeader>
      <RuleSection title="Trigger">
        <RuleSummaryLine rule={rule} context={context} />
      </RuleSection>
      <RuleSection title="Conditions">
        {rule.conditions.length === 0 ? (
          <RuleHint text="No conditions — applies to every card entering this status." />
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {rule.conditions.map((condition, index) => (
              <li key={index}>{describeCondition(condition, context.labels)}</li>
            ))}
          </ul>
        )}
      </RuleSection>
      <RuleSection title="Guards">
        {rule.guards.length === 0 ? (
          <RuleHint text="No guards — the transition is never blocked." />
        ) : (
          <ul className="flex flex-col gap-1 text-xs">
            {rule.guards.map((guard, index) => (
              <li key={index}>{guardText(guard, context.labels)}</li>
            ))}
          </ul>
        )}
      </RuleSection>
      <RuleSection title="Actions">
        <ul className="flex flex-col gap-1 text-xs">
          {rule.actions.map((action, index) => (
            <li key={index} className="flex items-center gap-2">
              {action.type === 'set_status' && action.statusKey === edge.toStatusKey ? (
                <span className="shrink-0 rounded bg-muted px-1 py-px text-[9px] uppercase">
                  edge
                </span>
              ) : null}
              <span className="min-w-0">
                {describeAction(action, {
                  agents: context.agents,
                  actors: context.actors,
                  departments: context.departments,
                  statuses: context.statuses,
                  labels: context.labels,
                })}
              </span>
            </li>
          ))}
        </ul>
      </RuleSection>
    </div>
  );
}

function RuleSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5" data-testid={`board-diagram-rule-${title}`}>
      <h3 className="font-medium text-foreground text-xs uppercase tracking-wider">{title}</h3>
      {children}
    </section>
  );
}

function RuleHint({ text }: { text: string }) {
  return <p className="text-muted-foreground text-xs">{text}</p>;
}

function statusLabel(statusKey: string, context: RuleContext): string {
  return context.statuses.find((status) => status.key === statusKey)?.label ?? statusKey;
}
