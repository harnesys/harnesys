import { type EvalParticipantTarget, type EvalParticipantView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { RotateCcwIcon, SaveIcon } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { evalRunnersQuery } from '@/shared/api/eval-bench';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';
import {
  baseValuesOfAgent,
  buildVariantPatch,
  type VariantPatchDraft,
} from '../lab/model/lab-patch';
import { diffVariantDrafts } from '../lab/model/lab-variant-diff';
import { useCreateEvalVariant } from '../lab/model/use-eval-lab';
import { EvalLabDraftDiff } from '../lab/ui/eval-lab-draft-diff';
import { EvalLabVariantFields } from '../lab/ui/eval-lab-variant-fields';
import {
  buildExternalTarget,
  type ExternalTargetValues,
  emptyExternalTargetValues,
  externalTargetSummary,
  externalTargetValidationErrors,
  externalTargetValues,
} from '../model/eval-model';
import { EvalExternalTargetFields } from './eval-model-select';

export function errorText(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

export function DialogError({ message }: { message: string | null }) {
  if (!message) {
    return null;
  }
  return (
    <p className="text-destructive text-sm" role="alert">
      {message}
    </p>
  );
}

export function ExternalColumnSettings({
  orgId,
  participant,
  target,
  saving,
  setSaving,
  onClose,
  onUpdate,
}: {
  orgId: string;
  participant: EvalParticipantView;
  target: Extract<EvalParticipantTarget, { kind: 'external' }>;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onClose: () => void;
  onUpdate: (participantId: string, target: EvalParticipantTarget) => Promise<void>;
}) {
  const runnersQuery = useQuery({ ...evalRunnersQuery(orgId), enabled: Boolean(orgId) });
  const [runnerId, setRunnerId] = useState(target.runnerId);
  const [values, setValues] = useState<ExternalTargetValues>(() => externalTargetValues(target));
  const [error, setError] = useState<string | null>(null);
  const runnerSelectId = useId();
  const runners = runnersQuery.data?.runners ?? [];
  const runnerItems = runners.map((runner) => ({
    value: runner.id,
    label: runner.available ? runner.label : `${runner.label} (unavailable)`,
  }));
  if (!runnerItems.some((item) => item.value === runnerId)) {
    runnerItems.push({ value: runnerId, label: runnerId });
  }
  const errors = externalTargetValidationErrors(runnerId, values);
  const baseline = externalTargetValues(target);
  const dirty =
    runnerId !== target.runnerId ||
    values.model.trim() !== baseline.model ||
    values.effort.trim() !== baseline.effort ||
    values.variant.trim() !== baseline.variant;
  const canSave = dirty && errors.length === 0 && !saving;
  const summary = externalTargetSummary(participant.target);

  const save = async () => {
    if (!canSave) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onUpdate(participant.id, buildExternalTarget(runnerId, values));
      onClose();
    } catch (caught) {
      setError(errorText(caught, 'Could not update participant'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="eval-external-settings">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={runnerSelectId} className="font-medium text-muted-foreground text-xs">
          External runner
        </label>
        {runnersQuery.isPending ? (
          <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
            <Spinner className="size-3" /> Loading runners…
          </span>
        ) : (
          <Select
            items={runnerItems}
            value={runnerId}
            disabled={saving}
            onValueChange={(next) => {
              if (typeof next === 'string' && next !== runnerId) {
                setRunnerId(next);
                setValues(emptyExternalTargetValues());
                setError(null);
              }
            }}
          >
            <SelectTrigger id={runnerSelectId} className="w-full" aria-label="External runner">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {runnerItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {runnersQuery.isError ? (
          <span className="text-destructive text-xs">
            Could not load runners: {runnersQuery.error.message}
          </span>
        ) : null}
      </div>
      <EvalExternalTargetFields
        orgId={orgId}
        runnerId={runnerId}
        values={values}
        disabled={saving}
        onChange={setValues}
      />
      {summary ? (
        <p className="text-muted-foreground text-xs">
          Current: <span className="text-foreground/80">{summary}</span>
        </p>
      ) : (
        <p className="text-muted-foreground text-xs">Current: runner default model</p>
      )}
      {errors.length > 0 ? (
        <p className="text-destructive text-xs" role="alert">
          {errors[0]}
        </p>
      ) : null}
      <DialogError message={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canSave}
          title={errors[0] ?? (dirty ? 'Save participant settings' : 'No changes to save')}
          onClick={() => void save()}
        >
          <SaveIcon />
          {saving ? 'Saving…' : 'Save settings'}
        </Button>
      </div>
    </div>
  );
}

export function ColumnSettingsEditor({
  orgId,
  participantId,
  base,
  baseDraft,
  initialDraft,
  baseLabel,
  overrideName,
  source,
  saving,
  setSaving,
  onClose,
  onUpdate,
  note,
  onResetToAgent,
}: {
  orgId: string;
  participantId: string;
  base: ReturnType<typeof baseValuesOfAgent>;
  baseDraft: VariantPatchDraft;
  initialDraft?: VariantPatchDraft;
  baseLabel: string;
  overrideName: string;
  source: { kind: 'agent'; agentId: string } | { kind: 'variant'; variantId: string };
  saving: boolean;
  setSaving: (value: boolean) => void;
  onClose: () => void;
  onUpdate: (participantId: string, target: EvalParticipantTarget) => Promise<void>;
  note?: ReactNode;
  onResetToAgent?: () => void;
}) {
  const createVariant = useCreateEvalVariant(orgId);
  const startingDraft = initialDraft ?? baseDraft;
  const [draft, setDraft] = useState<VariantPatchDraft>(() => startingDraft);
  const [error, setError] = useState<string | null>(null);
  const changes = diffVariantDrafts(baseDraft, draft);
  const dirty = diffVariantDrafts(startingDraft, draft).length > 0;

  const save = async () => {
    const built = buildVariantPatch(base, draft);
    if (built.error) {
      setError(built.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createVariant.mutateAsync({
        name: overrideName,
        source,
        ...(built.patch ? { patch: built.patch } : {}),
      });
      await onUpdate(participantId, { kind: 'variant', variantId: created.id });
      onClose();
    } catch (caught) {
      setError(errorText(caught, 'Could not update participant'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 pb-4" data-testid="eval-column-editor">
      {note ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/30 px-2.5 py-2 text-xs">
          {note}
          {onResetToAgent ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={saving}
              title="Reset this participant to the org agent settings"
              onClick={onResetToAgent}
            >
              <RotateCcwIcon className="size-3" />
              Reset to agent
            </Button>
          ) : null}
        </div>
      ) : null}
      {changes.length > 0 ? (
        <EvalLabDraftDiff
          base={baseDraft}
          draft={draft}
          baseLabel={baseLabel}
          defaultOpen={false}
        />
      ) : null}
      <EvalLabVariantFields
        orgId={orgId}
        draft={draft}
        modelText={base.modelText}
        modeBaseLabel={base.defaultModeId ?? 'Default'}
        disabled={saving}
        onChange={(field, value) => setDraft((current) => ({ ...current, [field]: value }))}
      />
      <DialogError message={error} />
      <div className="flex flex-wrap justify-end gap-2 pb-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || !dirty}
          onClick={() => setDraft(startingDraft)}
        >
          Undo changes
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving || !dirty}
          title={!dirty ? 'No changes to save' : 'Save participant settings'}
          onClick={() => void save()}
        >
          <SaveIcon />
          {saving ? 'Saving…' : 'Save settings'}
        </Button>
      </div>
    </div>
  );
}
