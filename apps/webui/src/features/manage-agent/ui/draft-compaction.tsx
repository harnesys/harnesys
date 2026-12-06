import type { PortRef, ProviderPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  type Agent,
  agentContextWindow,
  agentReplyReserve,
  compactionMarks,
  primaryModelIdOf,
} from '@/entities/agent';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { Pane } from '@/shared/ui/capability-rows';
import { CompactionThresholdBar } from '@/shared/ui/compaction-threshold-bar';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import {
  type CompactionDraft,
  compactionDraftFrom,
  toCompactionPortRef,
} from '../model/agent-compaction';
import { type ModelOption, modelGroups, modelOptions } from '../model/model-groups';
import { CompactionRuntimeControls } from './draft-compaction-runtime';
import { NumberField } from './pane-number-field';

const SAME_AS_AGENT = '__same_as_agent__';
export function DraftCompaction({
  agent,
  onChange,
}: {
  agent: Agent | null;
  onChange: (compaction: PortRef) => void;
}) {
  const providers = useQuery(providersQuery(getActiveOrgId() ?? '')).data ?? [];
  const groups = modelGroups(providers);
  const items = modelOptions(groups);
  const [draft, setDraft] = useState(() => compactionDraftFrom(agent?.compaction ?? null));
  function patch(partial: Partial<CompactionDraft>) {
    const next = { ...draft, ...partial };
    setDraft(next);
    onChange(toCompactionPortRef(next));
  }
  const summaryValue = summarySelectValue(draft, items);
  const summaryLabel =
    summaryValue === SAME_AS_AGENT
      ? 'Same as agent'
      : (items.find((item) => item.value === summaryValue)?.name ?? 'Same as agent');
  return (
    <Pane
      testId="agent-compaction-pane"
      label="Compaction"
      description="Context compaction policy for this agent."
    >
      <FieldGroup className="gap-2">
        <Field>
          <FieldLabel htmlFor="draft-compaction-summary-model">Summary model</FieldLabel>
          <Select
            items={[
              { value: SAME_AS_AGENT, label: 'Same as agent' },
              ...items.map((item) => ({ value: item.value, label: item.name })),
            ]}
            value={summaryValue}
            onValueChange={(next) => {
              if (typeof next !== 'string') {
                return;
              }
              if (next === SAME_AS_AGENT) {
                patch({ summaryProvider: '', summaryModel: '' });
                return;
              }
              const option = items.find((item) => item.value === next);
              if (!option) {
                return;
              }
              patch({ summaryProvider: option.provider, summaryModel: option.name });
            }}
            disabled={items.length === 0}
          >
            <SelectTrigger id="draft-compaction-summary-model" size="sm" className="w-full">
              {items.length === 0 ? (
                <SelectValue placeholder="Attach a model first" />
              ) : (
                <span
                  className={`min-w-0 flex-1 truncate text-left ${summaryValue === SAME_AS_AGENT ? '' : 'font-mono'}`}
                >
                  {summaryLabel}
                </span>
              )}
            </SelectTrigger>
            <SelectContent className="w-full" align="start">
              <SelectItem value={SAME_AS_AGENT}>Same as agent</SelectItem>
              {groups.map((group) => (
                <SelectGroup key={group.provider}>
                  <SelectLabel>{group.provider}</SelectLabel>
                  {group.models.map((item) => (
                    <SelectItem key={item.value} value={item.value} className="font-mono">
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription className="text-[11px] text-muted-foreground leading-snug">
            Optional. Empty = agent model for the summary call.
          </FieldDescription>
        </Field>
        <Field
          orientation="horizontal"
          className="items-center justify-between gap-4 rounded-lg border px-3 py-2"
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <FieldLabel htmlFor="draft-compaction-auto" className="font-normal text-sm">
              Auto compaction
            </FieldLabel>
            <FieldDescription className="text-[11px] text-muted-foreground leading-snug">
              Compact automatically when the context reaches the threshold. Off = manual /compact
              only.
            </FieldDescription>
          </div>
          <Switch
            id="draft-compaction-auto"
            size="sm"
            checked={draft.auto}
            onCheckedChange={(value) => patch({ auto: Boolean(value) })}
          />
        </Field>
        <CompactionThresholdPreview agent={agent} providers={providers} draft={draft} />
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            id="draft-compaction-threshold"
            label="Threshold, %"
            value={draft.thresholdPercent}
            placeholder="80"
            description="Auto compaction fires when the context passes this percent of the model context window. Ignored when Max context tokens is set. Clamp 10–100. Default 80."
            disabled={!draft.auto}
            onChange={(thresholdPercent) => patch({ thresholdPercent })}
          />
          <NumberField
            id="draft-compaction-reserve-cap"
            label="Reply reserve cap, %"
            value={draft.reserveCapPercent}
            placeholder="10"
            description="Upper bound for the reply reserve, as a percent of the context window. Reserve = min(model max output, this cap) and is subtracted from the window before the threshold applies. Clamp 0–90. Default 10."
            disabled={!draft.auto}
            onChange={(reserveCapPercent) => patch({ reserveCapPercent })}
          />
          <NumberField
            id="draft-compaction-protect"
            label="Protect recent, %"
            value={draft.protectRecentPercent}
            placeholder="10"
            description="Recent tail (percent of the model context window) kept out of every compaction, manual included. Ignored when Protect tail tokens is set. Clamp 0–90. Default 10."
            onChange={(protectRecentPercent) => patch({ protectRecentPercent })}
          />
          <NumberField
            id="draft-compaction-protect-turns"
            label="Protect recent turns"
            value={draft.protectRecentTurns}
            placeholder="0"
            description="Count of trailing user+agent turns kept out of every compaction, manual included. Empty = off."
            onChange={(protectRecentTurns) => patch({ protectRecentTurns })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            id="draft-compaction-max-context"
            label="Max context tokens"
            value={draft.maxContextTokens}
            placeholder="derived"
            description="Absolute token budget that arms compaction across the whole context. Empty = Threshold % of the model context window; setting it overrides Threshold %."
            disabled={!draft.auto}
            onChange={(maxContextTokens) => patch({ maxContextTokens })}
          />
          <NumberField
            id="draft-compaction-protect-tokens"
            label="Protect tail tokens"
            value={draft.protectTokens}
            placeholder="derived"
            description="Absolute tail kept out of every compaction, manual included. Empty = Protect recent % of the window; setting it overrides Protect recent %."
            onChange={(protectTokens) => patch({ protectTokens })}
          />
        </div>
        <Field
          orientation="horizontal"
          className="mt-2 items-center justify-between gap-4 rounded-lg border px-3 py-2"
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <FieldLabel htmlFor="draft-compaction-pre-note" className="font-normal text-sm">
              Pre-threshold note
            </FieldLabel>
            <FieldDescription className="text-[11px] text-muted-foreground leading-snug">
              Warn the agent shortly before the compaction threshold so it can persist important
              notes.
            </FieldDescription>
          </div>
          <Switch
            id="draft-compaction-pre-note"
            size="sm"
            disabled={!draft.auto}
            checked={draft.auto && draft.preCompactNote}
            onCheckedChange={(value) => patch({ preCompactNote: Boolean(value) })}
          />
        </Field>
        <NumberField
          id="draft-compaction-pre-note-gap"
          label="Pre-note gap, %"
          value={draft.preThresholdGapPercent}
          placeholder="10"
          description="Fire the pre-threshold note when the context reaches this percent below the threshold (fraction of the threshold). Clamp 0–90. Default 10."
          disabled={!draft.auto || !draft.preCompactNote}
          onChange={(preThresholdGapPercent) => patch({ preThresholdGapPercent })}
        />
        <CompactionRuntimeControls draft={draft} patch={patch} />
      </FieldGroup>
    </Pane>
  );
}
function summarySelectValue(draft: CompactionDraft, items: ModelOption[]): string {
  if (!draft.summaryProvider || !draft.summaryModel) {
    return SAME_AS_AGENT;
  }
  const found = items.find(
    (item) => item.provider === draft.summaryProvider && item.name === draft.summaryModel,
  );
  return found?.value ?? SAME_AS_AGENT;
}
function CompactionThresholdPreview({
  agent,
  providers,
  draft,
}: {
  agent: Agent | null;
  providers: ProviderPublic[];
  draft: CompactionDraft;
}) {
  const modelId = primaryModelIdOf(agent?.primaryModel, providers);
  const context = agentContextWindow(agent, modelId, providers);
  if (context === undefined) {
    return (
      <p className="font-mono text-[11px] text-muted-foreground tabular-nums leading-snug">
        context ? · model has no context window metadata
      </p>
    );
  }
  const reserve = agentReplyReserve(
    agent,
    modelId,
    providers,
    context,
    parsePercent(draft.reserveCapPercent, 0.1),
  );
  const marks = compactionMarks(toCompactionPortRef(draft), context, reserve);
  return (
    <div className="rounded-lg border px-3 py-2">
      <CompactionThresholdBar
        window={context}
        auto={marks?.auto}
        threshold={marks?.threshold}
        preNote={marks?.preNote}
        protect={marks?.protect}
        reserve={marks?.reserve}
        exhausted={marks?.exhausted}
        legend
      />
      <p className="mt-1 font-mono text-[10px] text-muted-foreground tabular-nums">
        context {formatNumber(context)} · usable {formatNumber(Math.max(0, context - reserve))}
      </p>
    </div>
  );
}
function parsePercent(value: string, fallback: number): number {
  const next = Number(value.trim());
  return Number.isFinite(next) ? Math.min(1, Math.max(0, next / 100)) : fallback;
}
function formatNumber(value: number | undefined): string {
  return value === undefined ? '?' : value.toLocaleString('en-US');
}
