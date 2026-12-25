import { DEFAULT_MEMORY_POLICY } from '@harnesys/contracts';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  PolicyNumber,
  PolicySection,
  type PolicySectionProps,
  policyBool,
  policyNumber,
  SwitchRow,
} from './memory-policy-sections';

const WRITE_DEDUPE_MODES = ['off', 'warn', 'require-supersede'] as const;

export function MemoryWritingSection({ policy, patch }: PolicySectionProps) {
  const rawMode = policy.writeDedupeMode;
  const mode =
    typeof rawMode === 'string' && (WRITE_DEDUPE_MODES as readonly string[]).includes(rawMode)
      ? rawMode
      : DEFAULT_MEMORY_POLICY.writeDedupeMode;
  return (
    <PolicySection title="Writing">
      <Field>
        <FieldLabel htmlFor="agent-memory-write-dedupe-mode">Write dedupe mode</FieldLabel>
        <Select value={mode} onValueChange={(next) => patch({ writeDedupeMode: next })}>
          <SelectTrigger id="agent-memory-write-dedupe-mode" className="w-full" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="off">Off</SelectItem>
            <SelectItem value="warn">Warn</SelectItem>
            <SelectItem value="require-supersede">Require supersede</SelectItem>
          </SelectContent>
        </Select>
        <FieldDescription className="text-[11px] leading-snug">
          How near-duplicate facts are handled on memory_write action 'write'. Default warn.
        </FieldDescription>
      </Field>
      <PolicyNumber
        id="agent-memory-write-dedupe-threshold"
        name="writeDedupeThreshold"
        label="Write dedupe threshold"
        description="Cosine similarity at which a write counts as a near-duplicate. Default 0.9."
        value={policyNumber(policy, 'writeDedupeThreshold')}
        fallback={DEFAULT_MEMORY_POLICY.writeDedupeThreshold}
        step={0.05}
        onCommit={(next) => patch({ writeDedupeThreshold: next ?? undefined })}
      />
      <SwitchRow
        id="agent-memory-require-long-key"
        label="Require key for long memory"
        description="Reject memory_write action 'write' to long scope without a non-empty key."
        checked={policyBool(policy, 'requireLongKey', DEFAULT_MEMORY_POLICY.requireLongKey)}
        onCheckedChange={(next) => patch({ requireLongKey: next })}
      />
    </PolicySection>
  );
}

export function MemoryRemindersSection({ policy, patch }: PolicySectionProps) {
  return (
    <PolicySection title="Reminders">
      <SwitchRow
        id="agent-memory-enforce"
        label="Enforce memory steps"
        description="Nudge the agent when it skips required memory steps in a run."
        checked={policyBool(policy, 'enforce', false)}
        onCheckedChange={(next) => patch({ enforce: next })}
      />
      <div className="grid grid-cols-2 gap-2">
        <PolicyNumber
          id="agent-memory-min-steps"
          name="minSteps"
          label="Min steps"
          description="Runs between enforcement nudges. Default 3."
          value={policyNumber(policy, 'minSteps')}
          fallback={DEFAULT_MEMORY_POLICY.minSteps}
          onCommit={(next) => patch({ minSteps: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-max-nudges"
          name="maxNudges"
          label="Max nudges"
          description="Max nudges per thread. Default 1."
          value={policyNumber(policy, 'maxNudges')}
          fallback={DEFAULT_MEMORY_POLICY.maxNudges}
          onCommit={(next) => patch({ maxNudges: next ?? undefined })}
        />
      </div>
    </PolicySection>
  );
}

export function MemoryPromoteSection({ policy, patch }: PolicySectionProps) {
  return (
    <PolicySection title="Promote">
      <SwitchRow
        id="agent-memory-promote"
        label="Promote important facts"
        description="Collect high-importance facts for approval into agent instructions."
        checked={policyBool(policy, 'promote', false)}
        onCheckedChange={(next) => patch({ promote: next })}
      />
      <PolicyNumber
        id="agent-memory-promote-threshold"
        name="promoteThreshold"
        label="Promote threshold"
        description="Importance at which long facts become promotion candidates. Default 8."
        value={policyNumber(policy, 'promoteThreshold')}
        fallback={DEFAULT_MEMORY_POLICY.promoteThreshold}
        onCommit={(next) => patch({ promoteThreshold: next ?? undefined })}
      />
      <PolicyNumber
        id="agent-memory-promote-confidence"
        name="promoteConfidence"
        label="Promotion confidence"
        description="Minimum P(yes) for a candidate fact to enter the promotion queue. Default 0.5."
        value={policyNumber(policy, 'promoteConfidence')}
        fallback={DEFAULT_MEMORY_POLICY.promoteConfidence}
        step={0.05}
        onCommit={(next) => patch({ promoteConfidence: next ?? undefined })}
      />
      <PolicyNumber
        id="agent-memory-promote-candidates-limit"
        name="promoteCandidatesLimit"
        label="Promote candidates limit"
        description="Max promotion candidates triaged per pass. Default 30."
        value={policyNumber(policy, 'promoteCandidatesLimit')}
        fallback={DEFAULT_MEMORY_POLICY.promoteCandidatesLimit}
        onCommit={(next) => patch({ promoteCandidatesLimit: next ?? undefined })}
      />
      <SwitchRow
        id="agent-memory-promote-on-missing-model"
        label="Promote all when decision model is missing"
        description="Legacy fallback: queue every candidate when triage cannot run. Off = fail closed."
        checked={policyBool(
          policy,
          'promoteOnMissingModel',
          DEFAULT_MEMORY_POLICY.promoteOnMissingModel,
        )}
        onCheckedChange={(next) => patch({ promoteOnMissingModel: next })}
      />
    </PolicySection>
  );
}

export function MemoryRetrievalSection({ policy, patch }: PolicySectionProps) {
  return (
    <PolicySection title="Retrieval log">
      <SwitchRow
        id="agent-memory-retrieval-log"
        label="Log memory retrievals"
        description="Record projected, searched and read facts with scores for evaluation."
        checked={policyBool(policy, 'retrievalLog', DEFAULT_MEMORY_POLICY.retrievalLog)}
        onCheckedChange={(next) => patch({ retrievalLog: next })}
      />
      <PolicyNumber
        id="agent-memory-retrieval-log-days"
        name="retrievalLogDays"
        label="Retrieval log retention (days)"
        description="Delete retrieval log rows older than this many days. Default 14."
        value={policyNumber(policy, 'retrievalLogDays')}
        fallback={DEFAULT_MEMORY_POLICY.retrievalLogDays}
        onCommit={(next) => patch({ retrievalLogDays: next ?? undefined })}
      />
    </PolicySection>
  );
}
