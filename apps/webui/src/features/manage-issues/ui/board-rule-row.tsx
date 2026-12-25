import type {
  ActorPublic,
  BoardRule,
  BoardRuleInput,
  BoardStatus,
  ExecutionProfileListItem,
} from '@harnesys/contracts';
import type { IssueLabelRecord } from '@harnesys/studio-shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  CopyIcon,
  EllipsisIcon,
  Loader2Icon,
  Trash2Icon,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { ruleSummary } from '../model/rule-summary';
import { ActionAdd } from './board-rule-action-add';
import { ActionRow } from './board-rule-action-row';
import { ConditionAdd } from './board-rule-condition-add';
import { ConditionRow } from './board-rule-condition-row';
import { GuardsEditor } from './board-rule-guards-editor';
import { TriggerEditor } from './board-rule-trigger-editor';

export function RuleRow({
  rule,
  index,
  orgId,
  statuses,
  agents,
  actors,
  departments,
  labels,
  profiles,
  defaultProfileId,
  onPatch,
  onRemove,
  onDuplicate,
  onMove,
  onFocus,
  saving = false,
  showTrigger = true,
  highlight = false,
  initialOpen = false,
}: {
  rule: BoardRule;
  index: number;
  orgId: string;
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  labels: IssueLabelRecord[];
  profiles: ExecutionProfileListItem[];
  defaultProfileId: string;
  onPatch: (patch: Partial<BoardRuleInput>) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  onMove: (delta: number) => void;
  onFocus?: () => void;
  saving?: boolean;
  showTrigger?: boolean;
  highlight?: boolean;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);

  const summary = ruleSummary({ rule, agents, actors, departments, statuses, labels, showTrigger });
  const title = rule.name ?? summary;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'group/rule rounded-lg border border-border/60 bg-card/40 transition-colors hover:border-border hover:bg-card/70',
        open && 'border-border bg-card/80',
        !rule.enabled && 'bg-muted/20 opacity-75',
        highlight && 'border-primary/50 ring-1 ring-primary/25',
      )}
      data-testid={`board-rule-${rule.id}`}
    >
      <div className="flex items-center gap-1 p-1.5">
        <CollapsibleTrigger
          className="group/head flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={onFocus}
        >
          <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-muted/70 font-mono text-[10px] text-muted-foreground tabular-nums">
            {index + 1}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              className={cn(
                'truncate text-xs',
                rule.name !== undefined ? 'font-medium text-foreground' : undefined,
                !rule.enabled && 'text-muted-foreground',
              )}
              title={rule.name}
            >
              {title}
            </span>
            {rule.name === undefined ? null : (
              <span className="truncate text-[10px] text-muted-foreground">{summary}</span>
            )}
          </span>
          {saving ? (
            <Loader2Icon
              aria-hidden="true"
              className="size-3 shrink-0 animate-spin text-muted-foreground"
            />
          ) : null}
          {rule.enabled ? null : (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-medium text-[9px] text-muted-foreground uppercase">
              Off
            </span>
          )}
          <ChevronRightIcon
            className={cn(
              'size-3 shrink-0 text-muted-foreground/50 transition-transform',
              open && 'rotate-90',
            )}
          />
        </CollapsibleTrigger>
        <Switch
          size="sm"
          checked={rule.enabled}
          aria-label={rule.enabled ? 'Rule enabled' : 'Rule disabled'}
          title={rule.enabled ? 'Disable rule' : 'Enable rule'}
          onCheckedChange={(enabled) => onPatch({ enabled })}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Rule actions"
                title="Rule actions"
                className="text-muted-foreground/60 hover:text-foreground"
              />
            }
          >
            <EllipsisIcon className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem onClick={() => onMove(-1)}>
              <ArrowUpIcon />
              Move up
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onMove(1)}>
              <ArrowDownIcon />
              Move down
            </DropdownMenuItem>
            {onDuplicate === undefined ? null : (
              <DropdownMenuItem onClick={onDuplicate}>
                <CopyIcon />
                Duplicate
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onRemove}>
              <Trash2Icon />
              Delete rule
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CollapsibleContent className="border-t">
        <div className="space-y-3 px-3 py-3">
          <RuleNameInput
            name={rule.name ?? ''}
            onCommit={(name) => onPatch({ name: name === '' ? undefined : name })}
          />
          {showTrigger ? (
            <Section label="When" hint="trigger">
              <TriggerEditor rule={rule} statuses={statuses} onPatch={onPatch} />
            </Section>
          ) : null}
          <Section label="Only if" hint="all must match" divider={showTrigger}>
            {rule.conditions.length === 0 ? (
              <p className="text-muted-foreground text-xs italic">
                No conditions — every issue here matches.
              </p>
            ) : (
              rule.conditions.map((condition, conditionIndex) => (
                <ConditionRow
                  key={`${condition.type}-${conditionIndex}`}
                  orgId={orgId}
                  condition={condition}
                  labels={labels}
                  onChange={(next) =>
                    onPatch({
                      conditions: rule.conditions.map((item, i) =>
                        i === conditionIndex ? next : item,
                      ),
                    })
                  }
                  onRemove={() =>
                    onPatch({
                      conditions: rule.conditions.filter((_, i) => i !== conditionIndex),
                    })
                  }
                />
              ))
            )}
            <ConditionAdd
              orgId={orgId}
              ruleId={rule.id}
              onAdd={(condition) => onPatch({ conditions: [...rule.conditions, condition] })}
            />
          </Section>
          <Section label="Guards" hint="block or skip when a check fails" divider>
            <GuardsEditor rule={rule} labels={labels} onPatch={onPatch} />
          </Section>
          <Section label="Then" hint="in this order" divider>
            {rule.actions.map((action, actionIndex) => (
              <ActionRow
                key={`${action.type}-${actionIndex}`}
                action={action}
                orgId={orgId}
                statuses={statuses}
                agents={agents}
                actors={actors}
                departments={departments}
                profiles={profiles}
                defaultProfileId={defaultProfileId}
                labels={labels}
                triggerType={rule.trigger.type}
                onPatch={(next) =>
                  onPatch({
                    actions: rule.actions.map((item, i) => (i === actionIndex ? next : item)),
                  })
                }
                onRemove={() =>
                  onPatch({ actions: rule.actions.filter((_, i) => i !== actionIndex) })
                }
              />
            ))}
            <ActionAdd
              ruleId={rule.id}
              agents={agents}
              statuses={statuses}
              labels={labels}
              triggerType={rule.trigger.type}
              onAdd={(action) => onPatch({ actions: [...rule.actions, action] })}
            />
          </Section>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function RuleNameInput({ name, onCommit }: { name: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(name);
  useEffect(() => {
    setDraft(name);
  }, [name]);
  return (
    <Input
      value={draft}
      placeholder="Rule name (optional)"
      aria-label="Rule name"
      className="h-7 text-xs"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const trimmed = draft.trim();
        if (trimmed !== name) {
          onCommit(trimmed);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function Section({
  label,
  hint,
  divider = false,
  children,
}: {
  label: string;
  hint?: string;
  divider?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn('space-y-1.5', divider && 'border-border/60 border-t pt-3')}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-xs">{label}</p>
        {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}
