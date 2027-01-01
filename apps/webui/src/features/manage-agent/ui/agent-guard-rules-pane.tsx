import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BanIcon,
  CheckIcon,
  PlusIcon,
  ShieldAlertIcon,
  SparklesIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';
import { type UseFormReturn, useFieldArray, useWatch } from 'react-hook-form';
import { orgToolsQuery } from '@/shared/api/org-capabilities';
import {
  blankGuardRule,
  GUARD_RULE_EXAMPLES,
  type GuardRuleFields,
  guardRuleSummary,
  MAX_TOOL_GUARD_RULES,
} from '@/shared/lib/tool-guards';
import { Button } from '@/shared/ui/button';
import { Pane, Row, RowChip, RowList } from '@/shared/ui/capability-rows';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import { GuardRuleRow } from './guard-rule-row';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export function AgentGuardRulesPane({ form, orgId }: { form: AgentFieldsForm; orgId: string }) {
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: 'guards' });
  const rules = useWatch({ control: form.control, name: 'guards' }) ?? [];
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const toolsQuery = useQuery({
    ...orgToolsQuery(orgId),
    enabled: Boolean(orgId),
  });
  const toolNames = (toolsQuery.data?.tools ?? []).map((tool) => tool.name).sort();
  const atLimit = rules.length >= MAX_TOOL_GUARD_RULES;

  function addRule(rule: GuardRuleFields = blankGuardRule()) {
    if (atLimit) {
      return;
    }
    append({ ...rule });
    setExpandedIndex(rules.length);
  }

  function removeRule(index: number) {
    remove(index);
    setExpandedIndex((current) => {
      if (current === null) {
        return null;
      }
      if (current === index) {
        return null;
      }
      return current > index ? current - 1 : current;
    });
  }

  function moveRule(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= rules.length) {
      return;
    }
    move(index, target);
    setExpandedIndex((current) => {
      if (current === null) {
        return null;
      }
      if (current === index) {
        return target;
      }
      if (current === target) {
        return index;
      }
      return current;
    });
  }

  return (
    <Pane
      testId="agent-guard-rules-pane"
      label="Tool guards"
      count={rules.length}
      description="Ordered allow / deny rules for tools and file paths. Evaluated top to bottom before permissions; the first match per path wins, and Allow only lifts guard denials."
      extra={
        <>
          <span className="mr-1 font-mono text-[10px] text-muted-foreground tabular-nums">
            {rules.length}/{MAX_TOOL_GUARD_RULES}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => addRule()}
            disabled={atLimit}
          >
            <PlusIcon />
            Add rule
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="sm" />}>
              <SparklesIcon />
              From example
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-60">
              {GUARD_RULE_EXAMPLES.map((example) => (
                <DropdownMenuItem
                  key={example.id}
                  disabled={atLimit}
                  onClick={() => addRule(example.rule)}
                >
                  <span className="flex min-w-0 flex-col">
                    <span>{example.title}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {example.description}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      <datalist id="agent-guard-tool-names">
        {toolNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {fields.length === 0 ? (
        <div
          className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-7 text-center"
          data-testid="agent-guard-rules-empty"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
            <ShieldAlertIcon className="size-4" />
          </span>
          <div>
            <p className="font-medium text-sm">No tool guard rules yet</p>
            <p className="mx-auto mt-1 max-w-md text-muted-foreground text-xs leading-relaxed">
              Block a tool or protect paths before permissions run. For example, deny{' '}
              <code className="font-mono text-foreground">edit_*</code> on{' '}
              <code className="font-mono text-foreground">**/*.spec.ts</code>; add a narrow allow
              rule above it for exceptions.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <Button type="button" variant="outline" size="xs" onClick={() => addRule()}>
              <PlusIcon />
              Add first rule
            </Button>
            {GUARD_RULE_EXAMPLES.slice(0, 3).map((example) => (
              <Button
                key={example.id}
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => addRule(example.rule)}
              >
                {example.title}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <RowList testId="agent-guard-rules-list">
          {fields.map((field, index) => {
            const rule = rules[index];
            if (!rule) {
              return null;
            }
            const expanded = expandedIndex === index;
            const title = rule.tool.trim() || 'New rule';
            const id = rule.id.trim();
            const errors = ruleErrorsOf(form, index);
            const invalid = Object.keys(errors).length > 0;
            return (
              <Row
                key={field.id}
                testId={`agent-guard-rule-${index}`}
                icon={
                  rule.decision === 'deny' ? (
                    <BanIcon className="text-destructive" />
                  ) : (
                    <CheckIcon className="text-status-ok" />
                  )
                }
                title={title}
                mono
                muted={title === 'New rule'}
                meta={`#${index + 1}${id === '' ? '' : ` · ${id}`}`}
                chips={
                  <>
                    <RowChip tone={rule.decision === 'deny' ? 'danger' : 'ok'}>
                      {rule.decision === 'deny' ? 'deny' : 'allow'}
                    </RowChip>
                    {invalid ? <RowChip tone="danger">invalid</RowChip> : null}
                  </>
                }
                summary={expanded ? undefined : guardRuleSummary(rule)}
                onToggle={() => setExpandedIndex(expanded ? null : index)}
                expanded={expanded}
                actions={
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Move ${title} up`}
                      disabled={index === 0}
                      onClick={() => moveRule(index, -1)}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Move ${title} down`}
                      disabled={index === fields.length - 1}
                      onClick={() => moveRule(index, 1)}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-xs"
                      aria-label={`Remove ${title}`}
                      onClick={() => removeRule(index)}
                    >
                      <Trash2Icon />
                    </Button>
                  </>
                }
                alwaysShowActions
              >
                {expanded ? (
                  <GuardRuleRow
                    form={form}
                    index={index}
                    total={rules.length}
                    rule={rule}
                    toolNames={toolNames}
                    errors={errors}
                  />
                ) : null}
              </Row>
            );
          })}
        </RowList>
      )}
    </Pane>
  );
}

function ruleErrorsOf(
  form: AgentFieldsForm,
  index: number,
): Partial<Record<keyof GuardRuleFields, string>> {
  const guardsErrors = form.formState.errors.guards as unknown;
  if (!Array.isArray(guardsErrors)) {
    return {};
  }
  const row = guardsErrors[index];
  if (!row || typeof row !== 'object') {
    return {};
  }
  const out: Partial<Record<keyof GuardRuleFields, string>> = {};
  for (const key of ['id', 'tool', 'path', 'decision', 'reason'] as const) {
    const entry = (row as Record<string, unknown>)[key];
    if (
      entry &&
      typeof entry === 'object' &&
      'message' in entry &&
      typeof (entry as { message?: unknown }).message === 'string'
    ) {
      out[key] = (entry as { message: string }).message;
    }
  }
  return out;
}
