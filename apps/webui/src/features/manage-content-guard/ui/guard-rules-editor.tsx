import type { GuardChecks, GuardPolicy, GuardRuleOverride } from '@harnesys/contracts';
import { RotateCcwIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { SettingsField } from '@/shared/ui/settings-kit';
import { AddRuleForm } from './guard-rule-add-form';
import { type ResolvedRule, RuleRow } from './guard-rule-row';

export function GuardRulesEditor({
  policy,
  update,
  checks,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  checks: GuardChecks;
}) {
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
  const setOverride = (id: string, override: GuardRuleOverride): void => {
    update({
      rules: {
        ...policy.rules,
        overrides: { ...policy.rules.overrides, [id]: override },
      },
    });
  };
  const resetOverride = (id: string): void => {
    const overrides = { ...policy.rules.overrides };
    delete overrides[id];
    update({ rules: { ...policy.rules, overrides } });
  };
  const removeBuiltIn = (id: string): void => {
    const overrides = { ...policy.rules.overrides };
    delete overrides[id];
    update({
      rules: {
        ...policy.rules,
        removed: [...policy.rules.removed, id],
        disabled: policy.rules.disabled.filter((entry) => entry !== id),
        overrides,
      },
    });
  };
  const updateCustom = (id: string, patch: GuardRuleOverride): void => {
    update({
      rules: {
        ...policy.rules,
        custom: policy.rules.custom.map((rule) =>
          rule.id === id
            ? {
                ...rule,
                ...(patch.label === undefined ? {} : { label: patch.label }),
                ...(patch.pattern === undefined ? {} : { pattern: patch.pattern }),
              }
            : rule,
        ),
      },
    });
  };
  const removeCustom = (id: string): void => {
    update({
      rules: {
        ...policy.rules,
        removed: policy.rules.removed.filter((entry) => entry !== id),
        custom: policy.rules.custom.filter((rule) => rule.id !== id),
      },
    });
  };

  const builtIn: ResolvedRule[] = checks.rules
    .filter((rule) => !policy.rules.removed.includes(rule.id))
    .map((rule) => ({ ...rule, ...policy.rules.overrides[rule.id] }));

  return (
    <SettingsField
      label="Prefilter rules"
      description="With the prefilter on, a decision call happens only when a rule matches. Any rule can be edited or deleted; a deleted built-in rule can be restored below. Custom patterns run on untrusted text, so keep them simple."
      testId="content-guard-rules"
      className="sm:flex-col"
      wide
    >
      <div className="flex w-full flex-col gap-3">
        <div className="overflow-hidden rounded-lg border" data-testid="content-guard-rules-table">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
                  <th className="w-12 px-3 py-2 font-medium">On</th>
                  <th className="w-52 px-3 py-2 font-medium">Rule</th>
                  <th className="w-56 px-3 py-2 font-medium">Description</th>
                  <th className="px-3 py-2 font-medium">Pattern</th>
                  <th className="w-24 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {builtIn.map((rule) => (
                  <RuleRow
                    key={rule.id}
                    rule={rule}
                    enabled={!policy.rules.disabled.includes(rule.id)}
                    overridden={policy.rules.overrides[rule.id] !== undefined}
                    onToggle={(enabled) => setRuleEnabled(rule.id, enabled)}
                    onSave={(patch) => setOverride(rule.id, patch)}
                    onReset={() => resetOverride(rule.id)}
                    onRemove={() => removeBuiltIn(rule.id)}
                  />
                ))}
                {policy.rules.custom.map((rule) => (
                  <RuleRow
                    key={rule.id}
                    rule={rule}
                    custom
                    enabled={!policy.rules.disabled.includes(rule.id)}
                    overridden={false}
                    onToggle={(enabled) => setRuleEnabled(rule.id, enabled)}
                    onSave={(patch) => updateCustom(rule.id, patch)}
                    onRemove={() => removeCustom(rule.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {policy.rules.removed.length === 0 ? null : (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="self-start"
            data-testid="content-guard-rules-restore"
            onClick={() => update({ rules: { ...policy.rules, removed: [] } })}
          >
            <RotateCcwIcon className="size-3" /> Restore {policy.rules.removed.length} deleted rule
            {policy.rules.removed.length === 1 ? '' : 's'}
          </Button>
        )}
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
  );
}
