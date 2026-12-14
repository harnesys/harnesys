import type { GuardChecks, GuardPolicy, GuardVerdictLabel } from '@harnesys/contracts';
import { Button } from '@/shared/ui/button';
import { SettingsField } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import { LABEL_TEXT } from '../model/guard-findings-labels';

const LABELS: readonly GuardVerdictLabel[] = [
  'none',
  'injection_attempt',
  'policy_violation',
  'credential_leak',
];

export function GuardRubricEditor({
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

  return (
    <>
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
    </>
  );
}
