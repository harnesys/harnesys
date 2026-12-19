import type { BoardFlow, BoardFlowNode, BoardRule } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { scriptTouchesStatus, warningTouchesStatus } from '../model/board-flow';
import { warningFixLabel } from '../model/board-flow-warning-fixes';
import { defaultSettleOutcomes, settleDraft } from '../model/board-settle-draft';
import { assignTargetLabel } from '../model/rule-targets';
import { runSettledOutcomeLabel } from '../model/run-settled-outcomes';
import { type RuleEditorContext, SectionTitle, WarningRow } from './board-flow-panel-bits';
import { ScriptStepsSection } from './board-flow-scripts';
import { RuleRow } from './board-rule-row';

function runCapText(node: BoardFlowNode): string {
  return node.maxRunsPerStatus === null
    ? 'board default'
    : `${node.maxRunsPerStatus} runs per card`;
}

function concurrencyText(node: BoardFlowNode): string {
  return node.maxConcurrentRuns === null ? 'board default' : String(node.maxConcurrentRuns);
}

export function NodeDetails({
  node,
  flow,
  rules,
  context,
  cardCounts,
}: {
  node: BoardFlowNode;
  flow: BoardFlow;
  rules: BoardRule[];
  context: RuleEditorContext;
  cardCounts: Record<string, number>;
}) {
  const nodeWarnings = flow.warnings.filter((warning) =>
    warningTouchesStatus(warning, node.statusKey),
  );
  const settleRules = (() => {
    const visible = new Map<string, BoardRule>();
    for (const entry of node.outcomes) {
      for (const ruleId of entry.ruleIds) {
        const rule = rules.find((candidate) => candidate.id === ruleId);
        if (rule !== undefined) {
          visible.set(rule.id, rule);
        }
      }
    }
    for (const rule of rules) {
      if (rule.trigger.type === 'run_settled' && rule.trigger.statusKey === node.statusKey) {
        visible.set(rule.id, rule);
      }
    }
    return [...visible.values()].sort((left, right) => left.position - right.position);
  })();
  const scriptSettleRules = rules
    .filter(
      (rule) => rule.trigger.type === 'script_settled' && rule.trigger.statusKey === node.statusKey,
    )
    .sort((left, right) => left.position - right.position);
  const nodeScripts = (flow.scripts ?? []).filter((script) =>
    scriptTouchesStatus(script, node.statusKey),
  );
  const columnRules = context.ordered.filter(
    (rule) => rule.trigger.type === 'status_entered' && rule.trigger.statusKey === node.statusKey,
  );
  const addColumnRule = () => {
    const conflicts = columnRules.some(
      (rule) =>
        rule.enabled &&
        rule.conditions.length === 0 &&
        rule.actions.some((action) => action.type === 'assign'),
    );
    context.editor.addRule({
      trigger: { type: 'status_entered', statusKey: node.statusKey },
      conditions: [],
      actions: [{ type: 'assign', target: { kind: 'assignee-department-lead' } }],
      guards: [],
      position: context.ordered.length,
      enabled: !conflicts,
    });
  };
  const addSettleRule = () => {
    const draft = settleDraft({
      node,
      outcomes: defaultSettleOutcomes(node),
      rules,
      statuses: context.statuses,
    });
    if (draft.target === null) {
      return;
    }
    context.editor.addRule({
      trigger: draft.trigger,
      conditions: [],
      actions: [{ type: 'set_status', statusKey: draft.target }],
      guards: [],
      position: context.ordered.length,
      enabled: true,
    });
  };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-foreground text-sm">{node.label}</span>
        <span className="font-mono text-[10px] text-muted-foreground">{node.statusKey}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
        <span className="text-muted-foreground">Category</span>
        <span className="text-foreground">{node.category}</span>
        <span className="text-muted-foreground">Entry column</span>
        <span className="text-foreground">{node.entry ? 'yes' : 'no'}</span>
        <span className="text-muted-foreground">Executor</span>
        <span className="text-foreground">
          {node.assignTarget === null
            ? 'No assign rule'
            : assignTargetLabel(node.assignTarget, context.actors, context.departments)}
        </span>
        <span className="text-muted-foreground">Column run cap</span>
        <span className="text-foreground">{runCapText(node)}</span>
        <span className="text-muted-foreground">Concurrency limit</span>
        <span className="text-foreground">{concurrencyText(node)}</span>
        <span className="text-muted-foreground">Cards here</span>
        <span className="text-foreground">{cardCounts[node.statusKey] ?? 0}</span>
      </div>
      {node.category === 'started' ? (
        <div className="flex flex-col gap-1.5 border-t pt-2">
          <div className="flex items-center gap-1.5">
            <SectionTitle>Settle edges ({settleRules.length})</SectionTitle>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-6 gap-1 px-1.5 text-[10px]"
              title="Add a settle edge from this column"
              onClick={addSettleRule}
            >
              <PlusIcon aria-hidden="true" className="size-3" />
              Add settle edge
            </Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {node.outcomes.map((entry) => (
              <span
                key={entry.outcome}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px]',
                  entry.ruleIds.length === 0
                    ? 'border-destructive/30 bg-destructive/5 text-destructive'
                    : 'border-border/80 bg-muted/40 text-muted-foreground',
                )}
              >
                {runSettledOutcomeLabel(entry.outcome)} · {entry.ruleIds.length}
              </span>
            ))}
          </div>
          <span className="text-[10px] text-muted-foreground/70 leading-snug">
            One rule can cover several outcomes. Uncovered outcomes raise a warning; a rule can
            branch by verdict or no verdict.
          </span>
          {settleRules.length === 0 ? (
            <span className="text-[10px] text-muted-foreground italic">
              Nothing moves the card when a run settles here yet.
            </span>
          ) : (
            <div className="flex flex-col gap-1">
              {settleRules.map((rule) => (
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
                    context.editor.moveRule(context.ordered, settleRules, rule, delta)
                  }
                />
              ))}
            </div>
          )}
          <span className="text-[10px] text-muted-foreground/70">
            Click a rule card to open its editor and highlight the edge on the canvas.
          </span>
        </div>
      ) : null}
      <ScriptStepsSection scripts={nodeScripts} context={context} />
      {scriptSettleRules.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t pt-2">
          <SectionTitle>Script settle rules ({scriptSettleRules.length})</SectionTitle>
          <span className="text-[10px] text-muted-foreground/70 leading-snug">
            These rules react when a script step settles for cards in this column.
          </span>
          <div className="flex flex-col gap-1">
            {scriptSettleRules.map((rule) => (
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
                  context.editor.moveRule(context.ordered, scriptSettleRules, rule, delta)
                }
              />
            ))}
          </div>
        </div>
      ) : null}
      {node.category === 'started' ? null : (
        <p className="border-t pt-2 text-[10px] text-muted-foreground leading-snug">
          {node.category === 'backlog'
            ? 'Backlog columns prepare cards (owner or entry assign). Runs settle only in started columns, so there are no settle edges here.'
            : 'This column is terminal: cards stop here and runs do not settle into a next edge. Column entry rules still fire when a card arrives.'}
        </p>
      )}
      <div className="flex flex-col gap-1.5 border-t pt-2">
        <div className="flex items-center gap-1.5">
          <SectionTitle>Column entry rules</SectionTitle>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto h-6 gap-1 px-1.5 text-[10px]"
            title="Add a status_entered rule for this column"
            onClick={addColumnRule}
          >
            <PlusIcon aria-hidden="true" className="size-3" />
            Add rule
          </Button>
        </div>
        {columnRules.length === 0 ? (
          <span className="text-[10px] text-muted-foreground italic">
            Nothing runs when a card enters this column.
          </span>
        ) : (
          <div className="flex flex-col gap-1.5">
            {columnRules.map((rule) => (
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
                showTrigger={false}
                initialOpen={columnRules.length === 1}
                saving={context.editor.pendingRuleIds.has(rule.id)}
                onPatch={(patch) => context.editor.patchRule(rule, patch)}
                onRemove={() => context.editor.removeRule(rule)}
                onDuplicate={() => context.editor.duplicateRule(rule, context.ordered)}
                onFocus={() => context.onRuleFocus(rule)}
                onMove={(delta) =>
                  context.editor.moveRule(context.ordered, columnRules, rule, delta)
                }
              />
            ))}
          </div>
        )}
      </div>
      {nodeWarnings.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t pt-2">
          <SectionTitle>Warnings</SectionTitle>
          {nodeWarnings.map((warning, warningIndex) => (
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
    </div>
  );
}
