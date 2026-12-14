import type { GuardChecks, GuardPolicy } from '@harnesys/contracts';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { GuardRubricEditor } from './guard-rubric-editor';
import { GuardRulesEditor } from './guard-rules-editor';

export function GuardChecksEditor({
  policy,
  update,
  checks,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  checks: GuardChecks;
}) {
  return (
    <SettingsSection
      label="What is checked"
      description="The guard's rules and decision rubric are editable, so a new threat does not wait for a release. Defaults are only a starting point."
      testId="content-guard-checks"
    >
      <GuardRubricEditor policy={policy} update={update} checks={checks} />
      <GuardRulesEditor policy={policy} update={update} checks={checks} />
    </SettingsSection>
  );
}
