import { EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { orgModePresetsQuery } from '@/shared/api/org-mode-presets';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type { VariantPatchDraft } from '../model/lab-patch';
import { EvalLabModelSection } from './eval-lab-model-section';

function FieldLabel({ children }: { children: string }) {
  return <span className="font-medium text-muted-foreground text-xs">{children}</span>;
}

export function EvalLabVariantFields({
  orgId,
  draft,
  modelText,
  modeBaseLabel,
  disabled,
  onChange,
}: {
  orgId: string;
  draft: VariantPatchDraft;
  modelText?: string;
  modeBaseLabel?: string;
  disabled?: boolean;
  onChange: (field: keyof VariantPatchDraft, value: string) => void;
}) {
  const instructionsId = useId();
  const roleId = useId();
  const skillsId = useId();
  const toolsId = useId();
  const modeSelectId = useId();
  const profileId = useId();
  const budgetId = useId();
  const packsId = useId();
  const configId = useId();
  const presetsQuery = useQuery({ ...orgModePresetsQuery(orgId), enabled: Boolean(orgId) });
  const presets = (presetsQuery.data?.items ?? []).filter((preset) => preset.id !== 'default');
  const modeDefaultLabel = modeBaseLabel
    ? `Default / inherit (base: ${modeBaseLabel})`
    : 'Default / inherit';
  const modeOptions = [
    { value: '__default__', label: modeDefaultLabel },
    ...presets.map((preset) => ({
      value: preset.id,
      label: preset.name === preset.id ? preset.name : `${preset.name} (${preset.id})`,
    })),
  ];
  if (
    draft.defaultModeId.length > 0 &&
    !modeOptions.some((option) => option.value === draft.defaultModeId)
  ) {
    modeOptions.push({ value: draft.defaultModeId, label: `${draft.defaultModeId} (current)` });
  }

  return (
    <div className="flex flex-col gap-4" data-testid="eval-column-fields">
      <label htmlFor={instructionsId} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Instructions</FieldLabel>
        <Textarea
          id={instructionsId}
          value={draft.instructions}
          onChange={(event) => onChange('instructions', event.target.value)}
          className="max-h-72 min-h-28 font-mono text-xs leading-relaxed"
          maxLength={EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS}
          disabled={disabled}
        />
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        <label htmlFor={roleId} className="flex min-w-0 flex-col gap-1.5 text-sm">
          <FieldLabel>Role</FieldLabel>
          <Input
            id={roleId}
            value={draft.role}
            onChange={(event) => onChange('role', event.target.value)}
            disabled={disabled}
          />
        </label>
        <label htmlFor={profileId} className="flex min-w-0 flex-col gap-1.5 text-sm">
          <FieldLabel>Execution profile</FieldLabel>
          <Input
            id={profileId}
            value={draft.executionProfileId}
            onChange={(event) => onChange('executionProfileId', event.target.value)}
            placeholder="Default"
            disabled={disabled}
          />
        </label>
      </div>
      <label htmlFor={skillsId} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Skills (comma-separated)</FieldLabel>
        <Input
          id={skillsId}
          value={draft.skills}
          onChange={(event) => onChange('skills', event.target.value)}
          placeholder="skill-a, skill-b"
          disabled={disabled}
        />
      </label>
      <label htmlFor={toolsId} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Tools (comma-separated)</FieldLabel>
        <Input
          id={toolsId}
          value={draft.tools}
          onChange={(event) => onChange('tools', event.target.value)}
          placeholder="tool-a, tool-b"
          disabled={disabled}
        />
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        <div className="flex min-w-0 flex-col gap-1.5 text-sm">
          <label htmlFor={modeSelectId}>
            <FieldLabel>Mode</FieldLabel>
          </label>
          <Select
            items={modeOptions}
            value={draft.defaultModeId.length > 0 ? draft.defaultModeId : '__default__'}
            disabled={disabled || presetsQuery.isPending}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                onChange('defaultModeId', next === '__default__' ? '' : next);
              }
            }}
          >
            <SelectTrigger id={modeSelectId} className="w-full" aria-label="Mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {modeOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[11px] text-muted-foreground">
            {presetsQuery.isError
              ? 'Could not load mode presets; showing current mode only.'
              : `Base default: ${modeBaseLabel ?? 'Default'}`}
          </span>
        </div>
        <label htmlFor={budgetId} className="flex min-w-0 flex-col gap-1.5 text-sm">
          <FieldLabel>Daily budget (USD, limit)</FieldLabel>
          <Input
            id={budgetId}
            type="number"
            min={0}
            step="0.01"
            value={draft.budgetUsdDaily}
            onChange={(event) => onChange('budgetUsdDaily', event.target.value)}
            placeholder="Inherit"
            disabled={disabled}
          />
        </label>
      </div>
      <EvalLabModelSection
        orgId={orgId}
        draft={draft}
        baseModelText={modelText}
        disabled={disabled}
        onChange={onChange}
      />
      <details className="rounded-lg border border-border/60 px-3 py-2.5">
        <summary className="cursor-pointer font-medium text-sm">Advanced agent settings</summary>
        <p className="mt-1 text-muted-foreground text-xs">
          Optional packs and extra agent config as JSON.
        </p>
        <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
          <label htmlFor={packsId} className="flex min-w-0 flex-col gap-1.5 text-sm">
            <FieldLabel>Packs (JSON)</FieldLabel>
            <Textarea
              id={packsId}
              value={draft.packsJson}
              onChange={(event) => onChange('packsJson', event.target.value)}
              className="max-h-48 min-h-20 font-mono text-xs"
              placeholder="{}"
              disabled={disabled}
            />
          </label>
          <label htmlFor={configId} className="flex min-w-0 flex-col gap-1.5 text-sm">
            <FieldLabel>Extra agent config (JSON)</FieldLabel>
            <Textarea
              id={configId}
              value={draft.configPatchJson}
              onChange={(event) => onChange('configPatchJson', event.target.value)}
              className="max-h-48 min-h-20 font-mono text-xs"
              placeholder="{}"
              disabled={disabled}
            />
          </label>
        </div>
      </details>
    </div>
  );
}
