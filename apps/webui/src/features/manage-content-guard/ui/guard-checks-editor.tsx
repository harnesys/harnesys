import {
  type GuardChecks,
  type GuardCustomRule,
  type GuardPolicy,
  type GuardVerdictLabel,
  isValidGuardPattern,
} from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { SettingsField, SettingsSection } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';
import { LABEL_TEXT } from '../model/guard-findings-labels';

const LABELS: readonly GuardVerdictLabel[] = [
  'none',
  'injection_attempt',
  'policy_violation',
  'credential_leak',
];

export function GuardChecksEditor({
  policy,
  update,
  checks,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  checks: GuardChecks;
}) {
  const instructions = policy.rubric.instructions ?? checks.instructions;
  const effectiveCriteria = (label: GuardVerdictLabel): string =>
    policy.rubric.criteria?.[label] ??
    checks.criteria.find((criterion) => criterion.label === label)?.description ??
    '';

  const setInstructions = (value: string): void => {
    update({ rubric: { ...policy.rubric, instructions: value } });
  };
  const resetInstructions = (): void => {
    const { instructions: _drop, ...rest } = policy.rubric;
    update({ rubric: rest });
  };
  const setCriterion = (label: GuardVerdictLabel, value: string): void => {
    update({
      rubric: {
        ...policy.rubric,
        criteria: { ...(policy.rubric.criteria ?? {}), [label]: value },
      },
    });
  };
  const resetCriterion = (label: GuardVerdictLabel): void => {
    const criteria = { ...(policy.rubric.criteria ?? {}) };
    delete criteria[label];
    update({ rubric: { ...policy.rubric, criteria } });
  };
  const setRuleEnabled = (id: string, enabled: boolean): void => {
    update({
      rules: {
        ...policy.rules,
        disabled: enabled
          ? policy.rules.disabled.filter((entry) => entry !== id)
          : [...policy.rules.disabled, id],
      },
    });
  };

  return (
    <SettingsSection
      label="What is checked"
      description="The guard's rules and decision rubric are editable, so a new threat does not wait for a release. Defaults are only a starting point."
      testId="content-guard-checks"
    >
      <SettingsField
        label="Decision question"
        description="The instruction sent with the scanned text. It must keep the model judging content as data."
        htmlFor="content-guard-instructions"
        testId="content-guard-instructions"
      >
        <div className="flex w-full flex-col items-end gap-1">
          <Textarea
            id="content-guard-instructions"
            rows={3}
            className="w-full font-mono text-xs"
            value={instructions}
            data-testid="content-guard-instructions-input"
            onChange={(event) => setInstructions(event.target.value)}
          />
          <Button type="button" variant="ghost" size="xs" onClick={resetInstructions}>
            Reset to default
          </Button>
        </div>
      </SettingsField>

      {LABELS.map((label) => (
        <SettingsField
          key={label}
          label={LABEL_TEXT[label]}
          description={`When the model should answer ${label}.`}
          htmlFor={`content-guard-criterion-${label}`}
          testId={`content-guard-criterion-${label}`}
        >
          <div className="flex w-full flex-col items-end gap-1">
            <Textarea
              id={`content-guard-criterion-${label}`}
              rows={2}
              className="w-full text-xs"
              value={effectiveCriteria(label)}
              data-testid={`content-guard-criterion-${label}-input`}
              onChange={(event) => setCriterion(label, event.target.value)}
            />
            <Button type="button" variant="ghost" size="xs" onClick={() => resetCriterion(label)}>
              Reset to default
            </Button>
          </div>
        </SettingsField>
      ))}

      <SettingsField
        label="Prefilter rules"
        description="With the prefilter on, a decision call happens only when a rule matches. A disabled rule stays listed but cannot trigger a scan on its own; custom patterns run on untrusted text, so keep them simple."
        testId="content-guard-rules"
        className="sm:flex-col"
        wide
      >
        <div className="flex w-full flex-col gap-3">
          <RulesTable
            checks={checks}
            policy={policy}
            onToggle={setRuleEnabled}
            onRemove={(id) =>
              update({
                rules: {
                  ...policy.rules,
                  custom: policy.rules.custom.filter((rule) => rule.id !== id),
                },
              })
            }
          />
          <AddRuleForm
            existing={[
              ...checks.rules.map((rule) => rule.id),
              ...policy.rules.custom.map((rule) => rule.id),
            ]}
            onAdd={(rule) =>
              update({ rules: { ...policy.rules, custom: [...policy.rules.custom, rule] } })
            }
          />
        </div>
      </SettingsField>
    </SettingsSection>
  );
}

function RulesTable({
  checks,
  policy,
  onToggle,
  onRemove,
}: {
  checks: GuardChecks;
  policy: GuardPolicy;
  onToggle: (id: string, enabled: boolean) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="content-guard-rules-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
              <th className="w-12 px-3 py-2 font-medium">On</th>
              <th className="w-56 px-3 py-2 font-medium">Rule</th>
              <th className="w-64 px-3 py-2 font-medium">Description</th>
              <th className="px-3 py-2 font-medium">Pattern</th>
              <th className="w-12 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {checks.rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={{ id: rule.id, label: rule.label, pattern: rule.pattern }}
                enabled={!policy.rules.disabled.includes(rule.id)}
                onToggle={(enabled) => onToggle(rule.id, enabled)}
              />
            ))}
            {policy.rules.custom.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                custom
                enabled={!policy.rules.disabled.includes(rule.id)}
                onToggle={(enabled) => onToggle(rule.id, enabled)}
                onRemove={() => onRemove(rule.id)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RuleRow({
  rule,
  enabled,
  custom = false,
  onToggle,
  onRemove,
}: {
  rule: GuardCustomRule;
  enabled: boolean;
  custom?: boolean;
  onToggle: (next: boolean) => void;
  onRemove?: () => void;
}) {
  return (
    <tr
      className="border-b transition-colors last:border-b-0 hover:bg-muted/30"
      data-testid={`content-guard-rule-${rule.id}`}
    >
      <td className="px-3 py-2 align-top">
        <Switch
          checked={enabled}
          size="sm"
          aria-label={`Enable ${rule.id}`}
          onCheckedChange={onToggle}
        />
      </td>
      <td className="px-3 py-2 align-top">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="font-mono font-normal">
            {rule.id}
          </Badge>
          {custom ? <Badge variant="outline">custom</Badge> : null}
        </div>
      </td>
      <td className="px-3 py-2 align-top text-muted-foreground text-xs">{rule.label}</td>
      <td className="px-3 py-2 align-top">
        <code className="break-all font-mono text-[11px] text-muted-foreground">
          {rule.pattern}
        </code>
      </td>
      <td className="px-3 py-2 text-right align-top">
        {onRemove === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Delete ${rule.id}`}
            onClick={onRemove}
          >
            <Trash2Icon className="size-3.5" />
          </Button>
        )}
      </td>
    </tr>
  );
}

function AddRuleForm({
  existing,
  onAdd,
}: {
  existing: readonly string[];
  onAdd: (rule: GuardCustomRule) => void;
}) {
  const [id, setId] = useState('');
  const [label, setLabel] = useState('');
  const [pattern, setPattern] = useState('');
  const idValid = /^[a-z0-9][a-z0-9-]*$/.test(id) && id.length <= 64 && !existing.includes(id);
  const patternValid = pattern.length > 0 && pattern.length <= 300 && isValidGuardPattern(pattern);
  const ready = idValid && patternValid && label.trim().length > 0;

  const add = (): void => {
    if (!ready) {
      return;
    }
    onAdd({ id, label: label.trim(), pattern });
    setId('');
    setLabel('');
    setPattern('');
  };

  return (
    <div className="flex flex-col gap-2 rounded-md border border-dashed px-3 py-2">
      <p className="text-muted-foreground text-xs">
        Add a rule. The id appears on findings as a signal; the pattern is a case-insensitive
        regular expression.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Input
          value={id}
          placeholder="id, e.g. supply-chain"
          className="h-8 w-52 font-mono text-xs"
          data-testid="content-guard-rule-id"
          onChange={(event) => setId(event.target.value)}
        />
        <Input
          value={label}
          placeholder="what it detects"
          className="h-8 w-64 text-xs"
          data-testid="content-guard-rule-label"
          onChange={(event) => setLabel(event.target.value)}
        />
        <Input
          value={pattern}
          placeholder="regex"
          className="h-8 min-w-64 flex-1 font-mono text-xs"
          data-testid="content-guard-rule-pattern"
          onChange={(event) => setPattern(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!ready}
          data-testid="content-guard-rule-add"
          onClick={add}
        >
          <PlusIcon className="size-3" /> Add rule
        </Button>
      </div>
      {id.length > 0 && !idValid ? (
        <p className="text-destructive text-xs">
          Use kebab-case a-z, 0-9 and dashes, and an id that is not taken.
        </p>
      ) : null}
      {pattern.length > 0 && !patternValid ? (
        <p className="text-destructive text-xs">This is not a valid regular expression.</p>
      ) : null}
    </div>
  );
}
