import type { PermissionRuleEffect } from '@harnesys/contracts';
import { fileRulePatternIssue } from '@harnesys/contracts';
import { BanIcon, CheckIcon, GlobeIcon, LaptopIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import type { PermissionRulePublic } from '@/entities/permission-rule/api/permission-rule';
import { Button } from '@/shared/ui/button';
import { Row, RowChip, RowHeader, RowList, RowSection } from '@/shared/ui/capability-rows';

export type RuleAction = 'read' | 'edit';

interface RuleGroup {
  key: string;
  pattern: string;
  hostId: string | null;
  hostLabel: string;
  agentId: string | null;
  actions: { id: string; action: RuleAction; effect: PermissionRuleEffect }[];
}

interface RulePathsSectionProps {
  rules: PermissionRulePublic[];
  nodeNames: Record<string, string>;
  onAdd: () => void;
  onRevoke: (ruleId: string) => void;
}

const TABLE_GRID =
  'grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(140px,200px)_minmax(160px,1fr)_56px_56px_44px] sm:gap-3';

export function RulePathsSection({ rules, nodeNames, onAdd, onRevoke }: RulePathsSectionProps) {
  const groups = fileRuleGroupsOf(rules, nodeNames);
  const shellRules = rules.filter((rule) => rule.kind === 'shell-cmd');
  const netRules = rules.filter((rule) => rule.kind === 'net-host');
  return (
    <section className="flex flex-col gap-2" data-testid="rule-paths-section">
      <RowHeader label="File paths, shell, and network">
        <Button variant="ghost" size="xs" onClick={onAdd}>
          <PlusIcon /> Add rule
        </Button>
      </RowHeader>
      {groups.length === 0 && shellRules.length === 0 && netRules.length === 0 ? (
        <p className="px-1 text-muted-foreground text-sm">
          No exceptions. The run's working directory is open by default. Unknown network hosts ask
          when OS sandbox network is blocked.
        </p>
      ) : (
        <div className="flex flex-col">
          {groups.length === 0 ? null : (
            <RowSection label="File paths" count={groups.length}>
              {groups.map((group) => (
                <RuleTableRow key={group.key} group={group} onRevoke={onRevoke} />
              ))}
            </RowSection>
          )}
          {shellRules.length === 0 ? null : (
            <RowSection label="Shell commands" count={shellRules.length}>
              <RowList>
                {shellRules.map((rule) => (
                  <Row
                    key={rule.id}
                    chevron="none"
                    icon={
                      rule.effect === 'allow' ? (
                        <CheckIcon className="text-status-ok" />
                      ) : (
                        <BanIcon className="text-destructive" />
                      )
                    }
                    title={rule.pattern}
                    summary={shellRuleSummary(rule)}
                    actions={
                      <Button
                        variant="destructive"
                        size="icon-xs"
                        aria-label={`Delete rule ${rule.pattern}`}
                        onClick={() => onRevoke(rule.id)}
                      >
                        <Trash2Icon />
                      </Button>
                    }
                    alwaysShowActions
                    testId="rule-shell-row"
                  />
                ))}
              </RowList>
            </RowSection>
          )}
          {netRules.length === 0 ? null : (
            <RowSection label="Network hosts" count={netRules.length}>
              <RowList>
                {netRules.map((rule) => (
                  <Row
                    key={rule.id}
                    chevron="none"
                    icon={
                      rule.effect === 'allow' ? (
                        <GlobeIcon className="text-status-ok" />
                      ) : (
                        <BanIcon className="text-destructive" />
                      )
                    }
                    title={rule.pattern}
                    summary={shellRuleSummary(rule)}
                    actions={
                      <Button
                        variant="destructive"
                        size="icon-xs"
                        aria-label={`Delete rule ${rule.pattern}`}
                        onClick={() => onRevoke(rule.id)}
                      >
                        <Trash2Icon />
                      </Button>
                    }
                    alwaysShowActions
                    testId="rule-net-row"
                  />
                ))}
              </RowList>
            </RowSection>
          )}
        </div>
      )}
    </section>
  );
}

function shellRuleSummary(rule: PermissionRulePublic): string {
  if (rule.agentId === null) {
    return `${rule.effect === 'allow' ? 'Allowed' : 'Denied'} for all agents in org`;
  }
  return rule.effect === 'allow' ? 'Allowed without asking' : 'Denied';
}

function fileRuleGroupsOf(
  rules: PermissionRulePublic[],
  nodeNames: Record<string, string>,
): RuleGroup[] {
  const groups = new Map<string, RuleGroup>();
  for (const rule of rules) {
    if (rule.kind !== 'fs-path') {
      continue;
    }
    const key = `${rule.agentId ?? ''}|${rule.hostId ?? ''}|${rule.pattern}`;
    const entry = { id: rule.id, action: rule.action ?? 'read', effect: rule.effect };
    const existing = groups.get(key);
    if (existing) {
      existing.actions.push(entry);
      continue;
    }
    groups.set(key, {
      key,
      pattern: rule.pattern,
      hostId: rule.hostId,
      hostLabel: rule.hostId === null ? 'any host' : (nodeNames[rule.hostId] ?? rule.hostId),
      agentId: rule.agentId,
      actions: [entry],
    });
  }
  return [...groups.values()];
}

function RuleTableRow({
  group,
  onRevoke,
}: {
  group: RuleGroup;
  onRevoke: (ruleId: string) => void;
}) {
  const stateOf = (action: RuleAction): PermissionRuleEffect | 'none' => {
    const entry = group.actions.find((item) => item.action === action);
    return entry?.effect ?? 'none';
  };
  const patternIssue = fileRulePatternIssue(group.pattern);
  return (
    <div className="-mx-2 rounded-md px-2 py-1.5 transition-colors hover:bg-muted/40">
      <div className={TABLE_GRID}>
        <span
          className="col-start-1 row-start-1 flex min-w-0 items-center gap-1.5"
          title={group.hostLabel}
        >
          {group.hostId === null ? (
            <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <LaptopIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-muted-foreground text-xs">{group.hostLabel}</span>
        </span>
        <div className="col-span-4 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:flex-nowrap">
          <span
            dir="rtl"
            className="max-sm:wrap-anywhere min-w-0 truncate text-left max-sm:overflow-visible max-sm:whitespace-normal max-sm:[direction:ltr]"
            title={`${group.pattern}${group.agentId === null ? ' · organization-wide' : ''}`}
          >
            <bdi className="block font-mono text-[12px] leading-5">{group.pattern}</bdi>
          </span>
          {patternIssue === undefined ? null : (
            <span className="inline-flex shrink-0" title={patternIssue}>
              <RowChip tone="danger">never matches</RowChip>
            </span>
          )}
          {group.agentId === null ? (
            <span className="shrink-0 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground leading-4">
              org
            </span>
          ) : null}
        </div>
        <div
          className="col-start-2 row-start-1 flex justify-center sm:col-start-3"
          title={stateTitle('read', stateOf('read'))}
        >
          <AccessCell state={stateOf('read')} />
        </div>
        <div
          className="col-start-3 row-start-1 flex justify-center sm:col-start-4"
          title={stateTitle('edit', stateOf('edit'))}
        >
          <AccessCell state={stateOf('edit')} />
        </div>
        <div className="col-start-4 row-start-1 flex justify-center sm:col-start-5">
          <Button
            variant="destructive"
            size="icon-xs"
            aria-label={`Delete rules for ${group.pattern}`}
            onClick={() => {
              for (const entry of group.actions) {
                onRevoke(entry.id);
              }
            }}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>
    </div>
  );
}

function AccessCell({ state }: { state: PermissionRuleEffect | 'none' }) {
  if (state === 'allow') {
    return <CheckIcon className="size-3.5 text-status-ok" />;
  }
  if (state === 'deny') {
    return <BanIcon className="size-3.5 text-destructive" />;
  }
  return <span className="text-muted-foreground/50 text-xs">–</span>;
}

function stateTitle(action: RuleAction, state: PermissionRuleEffect | 'none'): string {
  if (state === 'allow') {
    return `${action} allowed`;
  }
  if (state === 'deny') {
    return `${action} denied`;
  }
  return `${action} not configured`;
}
