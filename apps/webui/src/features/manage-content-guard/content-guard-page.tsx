import {
  type ContentGuardStatus,
  type GuardPolicy,
  parseGuardPolicy,
  UpdateContentGuardBodySchema,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  contentGuardStatusQuery,
  contentGuardStatusQueryKey,
  orgToolsQuery,
  providersQuery,
  saveContentGuardPolicy,
} from '@/shared/api';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/select';
import {
  SettingsErrorBanner,
  SettingsField,
  SettingsSave,
  SettingsSection,
  SettingsToggle,
  SettingsWarnBanner,
} from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { Slider } from '@/shared/ui/slider';
import { GuardFindingsPanel } from './ui/guard-findings-panel';
import { SkipToolsField } from './ui/skip-tools-field';

export function ContentGuardPage({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const status = useQuery(contentGuardStatusQuery(orgId));
  const providers = useQuery(providersQuery(orgId));
  const tools = useQuery(orgToolsQuery(orgId));
  const saved = status.data?.policy;
  const [draft, setDraft] = useState<GuardPolicy | null>(null);
  useEffect(() => {
    if (saved !== undefined) {
      setDraft(saved);
    }
  }, [saved]);
  const policy = draft ?? saved ?? parseGuardPolicy(undefined);
  const pinnedMissing =
    policy.modelId !== undefined &&
    !(providers.data ?? []).some((provider) =>
      provider.models.some((model) => model.id === policy.modelId && model.kind === 'decision'),
    );
  const decisionModels = (providers.data ?? []).flatMap((provider) =>
    provider.models
      .filter((model) => model.kind === 'decision')
      .map((model) => ({ id: model.id, label: `${provider.name} / ${model.name}` })),
  );
  const knownModels = new Map(
    (providers.data ?? []).flatMap((provider) =>
      provider.models.map((model) => [
        model.id,
        `${provider.name} / ${model.name} (${model.kind})`,
      ]),
    ),
  );
  const selectedModelLabel =
    policy.modelId === undefined
      ? 'Organization default'
      : (knownModels.get(policy.modelId) ?? 'Model is not attached');
  const parsed = UpdateContentGuardBodySchema.safeParse(policy);
  const save = useMutation({
    mutationFn: (body: GuardPolicy) => saveContentGuardPolicy(orgId, body),
    onSuccess: async (next: ContentGuardStatus) => {
      setDraft(next.policy);
      await queryClient.invalidateQueries({ queryKey: contentGuardStatusQueryKey(orgId) });
    },
  });
  const dirty = saved !== undefined && JSON.stringify(policy) !== JSON.stringify(saved);
  const update = (patch: Partial<GuardPolicy>): void => {
    setDraft({ ...policy, ...patch });
  };
  const thresholdPercent = Math.round(policy.threshold * 100);

  return (
    <div className="flex w-full flex-col gap-6" data-testid="content-guard-settings-page">
      <SettingsPageHead
        title="Content guard"
        description="Screens untrusted content with a decision model before an agent reads it."
      />
      {status.isError ? <SettingsErrorBanner message={status.error.message} /> : null}
      {status.data !== undefined && status.data.decisionModel === null ? (
        <SettingsWarnBanner title="Screening is inactive: no Decision-kind model">
          Attach a model of kind Decision on the Models page. Until then every scan is skipped and
          the thread marks it as skipped.
        </SettingsWarnBanner>
      ) : null}
      {status.data !== undefined ? (
        <p className="text-muted-foreground text-xs" data-testid="content-guard-spend">
          Today: {status.data.spendToday.calls} guard calls, $
          {status.data.spendToday.usd.toFixed(4)}
          {status.data.decisionModel === null
            ? ''
            : ` · ${status.data.decisionModel.provider} / ${status.data.decisionModel.model}`}
        </p>
      ) : null}

      <SettingsSection
        label="Screening"
        description="Tool output, inbound transport messages and memory facts are screened separately."
        testId="content-guard-screening"
      >
        <SettingsToggle
          id="content-guard-enabled"
          testId="content-guard-enabled"
          label="Enable content guard"
          description="Off means no decision calls and no guard events."
          checked={policy.enabled}
          onCheckedChange={(enabled) => update({ enabled })}
        />
        <SettingsField
          label="Mode"
          description="Dry run records verdicts in the thread without changing the content."
          testId="content-guard-mode"
        >
          <Select
            value={policy.mode}
            onValueChange={(value) => update({ mode: value === 'enforce' ? 'enforce' : 'dry_run' })}
          >
            <SelectTrigger className="w-56" data-testid="content-guard-mode-select">
              <span>{policy.mode === 'enforce' ? 'Enforce' : 'Dry run'}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="dry_run">Dry run</SelectItem>
              <SelectItem value="enforce">Enforce</SelectItem>
            </SelectContent>
          </Select>
        </SettingsField>
        <SettingsToggle
          id="content-guard-tool-output"
          testId="content-guard-tool-output"
          label="Tool output"
          description="Results the agent reads after a tool call."
          checked={policy.seams.tool_output}
          onCheckedChange={(tool_output) => update({ seams: { ...policy.seams, tool_output } })}
        />
        <SettingsToggle
          id="content-guard-external-event"
          testId="content-guard-external-event"
          label="Inbound messages"
          description="Transport messages that start or continue a thread; a flagged message is not delivered."
          checked={policy.seams.external_event}
          onCheckedChange={(external_event) =>
            update({ seams: { ...policy.seams, external_event } })
          }
        />
        <SettingsToggle
          id="content-guard-memory-fact"
          testId="content-guard-memory-fact"
          label="Memory facts"
          description="Candidate facts before they are promoted into memory."
          checked={policy.seams.memory_fact}
          onCheckedChange={(memory_fact) => update({ seams: { ...policy.seams, memory_fact } })}
        />
        <SettingsToggle
          id="content-guard-skill"
          testId="content-guard-skill"
          label="Skills"
          description="Skill bodies the agent loads with load_skill; a quarantined skill does not reach the model."
          checked={policy.seams.skill}
          onCheckedChange={(skill) => update({ seams: { ...policy.seams, skill } })}
        />
      </SettingsSection>

      <SettingsSection
        label="Model and threshold"
        description="A verdict acts only above the threshold, and each scan costs one decision call."
        testId="content-guard-model-settings"
      >
        <SettingsField
          label="Decision model"
          description="Organization default uses the first Decision-kind model attached to this organization."
          htmlFor="content-guard-model"
          testId="content-guard-model"
        >
          <div className="flex w-full flex-col items-end gap-1">
            <Select
              value={policy.modelId ?? ''}
              onValueChange={(value) =>
                update(value === null || value === '' ? { modelId: undefined } : { modelId: value })
              }
            >
              <SelectTrigger className="w-64" data-testid="content-guard-model-select">
                <span className="truncate">{selectedModelLabel}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">Organization default</SelectItem>
                {pinnedMissing && policy.modelId !== undefined ? (
                  <SelectItem value={policy.modelId}>Missing model {policy.modelId}</SelectItem>
                ) : null}
                {decisionModels.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    {model.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {decisionModels.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                No Decision-kind model attached yet — add one on the Models page.
              </p>
            ) : null}
          </div>
        </SettingsField>
        <SettingsField
          label="Threshold"
          description={`A verdict acts from ${thresholdPercent}% confidence upward.`}
          htmlFor="content-guard-threshold"
          testId="content-guard-threshold"
        >
          <div className="flex w-full max-w-xs items-center gap-3">
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={policy.threshold}
              aria-label="Verdict threshold"
              data-testid="content-guard-threshold-slider"
              onValueChange={(next) => {
                const value = Array.isArray(next) ? next[0] : next;
                if (typeof value === 'number' && Number.isFinite(value)) {
                  update({ threshold: value });
                }
              }}
            />
            <span className="w-10 text-right text-xs tabular-nums">{thresholdPercent}%</span>
          </div>
        </SettingsField>
        <SettingsToggle
          id="content-guard-heuristics"
          testId="content-guard-heuristics"
          label="Heuristic prefilter"
          description="Spend a decision call only when suspicious patterns are present."
          checked={policy.heuristics}
          onCheckedChange={(heuristics) => update({ heuristics })}
        />
        <SettingsField
          label="When something is flagged"
          description="Tag delivers the content with a warning header. Quarantine withholds it until a person releases the finding."
          testId="content-guard-on-hit"
        >
          <Select
            value={policy.onHit}
            onValueChange={(value) =>
              update({ onHit: value === 'quarantine' ? 'quarantine' : 'tag' })
            }
          >
            <SelectTrigger className="w-56" data-testid="content-guard-on-hit-select">
              <span>{policy.onHit === 'quarantine' ? 'Quarantine' : 'Tag and warn'}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tag">Tag and warn</SelectItem>
              <SelectItem value="quarantine">Quarantine</SelectItem>
            </SelectContent>
          </Select>
        </SettingsField>
      </SettingsSection>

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
          description="Organization-wide cap, counted from the usage ledger."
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

      <SettingsSection
        label="Exclusions"
        description="Tools whose results are never scanned, for example internal lookups."
        testId="content-guard-skip-tools"
      >
        <SettingsField
          label="Skip tools"
          description="Pick a tool, or leave the list empty to screen every tool result."
          testId="content-guard-skip-tools-field"
        >
          <SkipToolsField
            testId="content-guard-skip-tools"
            value={policy.skipTools}
            tools={tools.data?.tools ?? []}
            onChange={(skipTools) => update({ skipTools })}
          />
        </SettingsField>
      </SettingsSection>

      <SettingsSave
        dirty={dirty}
        pending={save.isPending}
        invalid={!parsed.success}
        onSave={() => save.mutate(policy)}
        onDiscard={() => setDraft(saved ?? parseGuardPolicy(undefined))}
        testId="content-guard-save"
      />
      {save.isError ? <SettingsErrorBanner message={save.error.message} /> : null}

      <GuardFindingsPanel
        orgId={orgId}
        enabled={policy.enabled}
        hasDecisionModel={status.data !== undefined && status.data.decisionModel !== null}
      />
    </div>
  );
}
