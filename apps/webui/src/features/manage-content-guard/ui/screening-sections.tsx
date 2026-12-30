import type { GuardPolicy } from '@harnesys/contracts';
import type { ProviderPublic } from '@harnesys/studio-shared';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/select';
import { SettingsField, SettingsSection, SettingsToggle } from '@/shared/ui/settings-kit';
import { Slider } from '@/shared/ui/slider';

export function ScreeningSection({
  policy,
  update,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
}) {
  return (
    <SettingsSection
      label="Screening"
      description="Tool output, inbound transport messages, trigger events, memory facts and skill bodies are screened separately."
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
        description="Transport messages that start or continue a thread. A flagged message is always blocked, whatever the reaction above says."
        checked={policy.seams.external_event}
        onCheckedChange={(external_event) => update({ seams: { ...policy.seams, external_event } })}
      />
      <SettingsToggle
        id="content-guard-trigger-event"
        testId="content-guard-trigger-event"
        label="Trigger events"
        description="Incoming trigger events (Gmail message, feeds, and other automations). A flagged event is always blocked before it reaches a thread, workflow, script, or notification, whatever the reaction above says."
        checked={policy.seams.trigger_event}
        onCheckedChange={(trigger_event) => update({ seams: { ...policy.seams, trigger_event } })}
      />
      <SettingsToggle
        id="content-guard-memory-fact"
        testId="content-guard-memory-fact"
        label="Memory facts"
        description="Memory facts projected into the agent's context."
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
  );
}

export function ModelSection({
  policy,
  update,
  providers,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
  providers: readonly ProviderPublic[];
}) {
  const pinnedMissing =
    policy.modelId !== undefined &&
    !providers.some((provider) =>
      provider.models.some((model) => model.id === policy.modelId && model.kind === 'decision'),
    );
  const decisionModels = providers.flatMap((provider) =>
    provider.models
      .filter((model) => model.kind === 'decision')
      .map((model) => ({ id: model.id, label: `${provider.name} / ${model.name}` })),
  );
  const knownModels = new Map(
    providers.flatMap((provider) =>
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
  const thresholdPercent = Math.round(policy.threshold * 100);

  return (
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
              No Decision-kind model attached yet — add one in Settings → Integrations → Providers.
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
  );
}
