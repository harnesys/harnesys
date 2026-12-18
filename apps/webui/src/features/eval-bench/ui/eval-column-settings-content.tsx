import {
  type AgentPublic,
  type EvalParticipantTarget,
  type EvalParticipantView,
  type EvalVariantView,
} from '@harnesys/contracts';
import { useState } from 'react';
import {
  baseValuesOfAgent,
  baseValuesOfVariant,
  baseVariantDraft,
  variantDraftFromVariant,
} from '../lab/model/lab-patch';
import { ColumnSettingsEditor, ExternalColumnSettings } from './eval-column-settings-editors';

export function EvalColumnSettingsContent({
  orgId,
  participant,
  agent,
  variant,
  baseAgent,
  onClose,
  onUpdate,
}: {
  orgId: string;
  participant: EvalParticipantView;
  agent: AgentPublic | null;
  variant: EvalVariantView | null;
  baseAgent: AgentPublic | null;
  onClose: () => void;
  onUpdate: (participantId: string, target: EvalParticipantTarget) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  if (participant.target.kind === 'external') {
    return (
      <ExternalColumnSettings
        key={`${participant.id}-${participant.target.runnerId}-${participant.target.model ?? ''}-${participant.target.effort ?? ''}-${participant.target.variant ?? ''}`}
        orgId={orgId}
        participant={participant}
        target={participant.target}
        saving={saving}
        setSaving={setSaving}
        onClose={onClose}
        onUpdate={onUpdate}
      />
    );
  }
  if (participant.target.kind === 'agent') {
    if (!agent) {
      return <p className="text-muted-foreground text-sm">Agent settings are unavailable.</p>;
    }
    return (
      <ColumnSettingsEditor
        key={agent.id}
        orgId={orgId}
        participantId={participant.id}
        base={baseValuesOfAgent(agent)}
        baseDraft={baseVariantDraft(agent)}
        baseLabel={agent.name}
        overrideName={`${agent.name} override`}
        source={{ kind: 'agent', agentId: agent.id }}
        saving={saving}
        setSaving={setSaving}
        onClose={onClose}
        onUpdate={onUpdate}
        note={
          <span className="text-muted-foreground">
            Changes apply only to this participant. The org agent stays untouched.
          </span>
        }
      />
    );
  }
  if (!variant) {
    return <p className="text-muted-foreground text-sm">Participant settings are unavailable.</p>;
  }
  const resetAgentId = variant.sourceAgentId;
  const initialDraft = variantDraftFromVariant(variant);
  const resetToAgent = resetAgentId
    ? async () => {
        setSaving(true);
        try {
          await onUpdate(participant.id, { kind: 'agent', agentId: resetAgentId });
          onClose();
        } catch {
          // Parent surfaces the error toast; keep the inspector open.
        } finally {
          setSaving(false);
        }
      }
    : undefined;
  if (baseAgent) {
    return (
      <ColumnSettingsEditor
        key={variant.id}
        orgId={orgId}
        participantId={participant.id}
        base={baseValuesOfAgent(baseAgent)}
        baseDraft={baseVariantDraft(baseAgent)}
        initialDraft={initialDraft}
        baseLabel={baseAgent.name}
        overrideName={`${baseAgent.name} override`}
        source={{ kind: 'agent', agentId: baseAgent.id }}
        saving={saving}
        setSaving={setSaving}
        onClose={onClose}
        onUpdate={onUpdate}
        note={
          <span className="text-muted-foreground">
            Customized from {baseAgent.name}. Changes apply only to this participant.
          </span>
        }
        onResetToAgent={resetToAgent ? () => void resetToAgent() : undefined}
      />
    );
  }
  return (
    <ColumnSettingsEditor
      key={variant.id}
      orgId={orgId}
      participantId={participant.id}
      base={baseValuesOfVariant(variant)}
      baseDraft={initialDraft}
      baseLabel="previous settings"
      overrideName={`${variant.name} override`}
      source={{ kind: 'variant', variantId: variant.id }}
      saving={saving}
      setSaving={setSaving}
      onClose={onClose}
      onUpdate={onUpdate}
      note={
        <span className="text-muted-foreground">
          Customized participant settings. Changes apply only to this participant.
        </span>
      }
      onResetToAgent={resetToAgent ? () => void resetToAgent() : undefined}
    />
  );
}
