import type { GuardPolicy } from '@harnesys/contracts';
import { Input } from '@/shared/ui/input';
import { SettingsField, SettingsSection } from '@/shared/ui/settings-kit';
import { SignalFloorsEditor } from './signal-floors-field';

export function LimitsSection({
  policy,
  update,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
}) {
  return (
    <SettingsSection
      label="Spend limits"
      description="Every scan is capped three ways, and guard spend never counts against an agent budget."
      testId="content-guard-limits"
    >
      <SettingsField
        label="Characters per scan"
        description="Each scan clips the text to this length before the decision call."
        htmlFor="content-guard-chars"
        testId="content-guard-chars"
      >
        <Input
          id="content-guard-chars"
          type="number"
          min={1000}
          max={40000}
          step={500}
          className="w-36"
          value={policy.charsPerScan}
          onChange={(event) => update({ charsPerScan: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Calls per run"
        description="Hard cap on decision calls inside one run."
        htmlFor="content-guard-calls-run"
        testId="content-guard-calls-run"
      >
        <Input
          id="content-guard-calls-run"
          type="number"
          min={0}
          max={16}
          className="w-36"
          value={policy.batchesPerRun}
          onChange={(event) => update({ batchesPerRun: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Calls per day"
        description="Organization-wide cap, counted from the usage ledger for the organization's day."
        htmlFor="content-guard-calls-day"
        testId="content-guard-calls-day"
      >
        <Input
          id="content-guard-calls-day"
          type="number"
          min={0}
          className="w-36"
          value={policy.batchesPerDay}
          onChange={(event) => update({ batchesPerDay: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Daily budget, USD"
        description="Guard spend is billed to the organization, never to the agent."
        htmlFor="content-guard-usd"
        testId="content-guard-usd"
      >
        <Input
          id="content-guard-usd"
          type="number"
          min={0}
          step={0.1}
          className="w-36"
          value={policy.usdPerDay}
          onChange={(event) => update({ usdPerDay: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Sample clean outputs"
        description="Scan one in every N clean results to measure misses (0 disables sampling)."
        htmlFor="content-guard-sample"
        testId="content-guard-sample"
      >
        <Input
          id="content-guard-sample"
          type="number"
          min={0}
          max={1000}
          className="w-36"
          value={policy.sampleEveryN}
          onChange={(event) => update({ sampleEveryN: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Findings retention, days"
        description="Older findings are deleted as new ones arrive; releases outlive their finding."
        htmlFor="content-guard-retention"
        testId="content-guard-retention"
      >
        <Input
          id="content-guard-retention"
          type="number"
          min={1}
          max={365}
          className="w-36"
          value={policy.retentionDays}
          onChange={(event) => update({ retentionDays: Number(event.target.value) })}
        />
      </SettingsField>
    </SettingsSection>
  );
}

export function AdvancedSection({
  policy,
  update,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
}) {
  return (
    <SettingsSection
      label="Advanced"
      description="Tuning for cost, latency and noise. These are the values the guard ships with; change them only with a reason."
      testId="content-guard-advanced"
    >
      <SettingsField
        label="Decision timeout, ms"
        description="A scan that takes longer is abandoned and recorded with reason timeout."
        htmlFor="content-guard-timeout"
        testId="content-guard-timeout"
      >
        <Input
          id="content-guard-timeout"
          type="number"
          min={500}
          max={10000}
          step={100}
          className="w-36"
          value={policy.decisionTimeoutMs}
          onChange={(event) => update({ decisionTimeoutMs: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Signal floors"
        description="A floor lowers the global threshold when that signal is present. Use it only for signals that are strong on their own."
        testId="content-guard-floors"
        className="sm:flex-col"
        wide
      >
        <SignalFloorsEditor policy={policy} update={update} />
      </SettingsField>
      <SettingsField
        label="Verdict cache, hours"
        description="Identical content is not scanned twice inside this window. 0 disables the cache."
        htmlFor="content-guard-cache"
        testId="content-guard-cache"
      >
        <Input
          id="content-guard-cache"
          type="number"
          min={0}
          max={168}
          className="w-36"
          value={policy.verdictCacheHours}
          onChange={(event) => update({ verdictCacheHours: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Excerpt length"
        description="Characters of the scanned span stored on a finding, secrets redacted. 0 stores signals only."
        htmlFor="content-guard-excerpt"
        testId="content-guard-excerpt"
      >
        <Input
          id="content-guard-excerpt"
          type="number"
          min={0}
          max={2000}
          step={50}
          className="w-36"
          value={policy.excerptChars}
          onChange={(event) => update({ excerptChars: Number(event.target.value) })}
        />
      </SettingsField>
      <SettingsField
        label="Release lifetime, days"
        description="After this many days a released hash expires and the content is quarantined again."
        htmlFor="content-guard-release-days"
        testId="content-guard-release-days"
      >
        <Input
          id="content-guard-release-days"
          type="number"
          min={1}
          max={3650}
          className="w-36"
          value={policy.releaseDays}
          onChange={(event) => update({ releaseDays: Number(event.target.value) })}
        />
      </SettingsField>
    </SettingsSection>
  );
}
