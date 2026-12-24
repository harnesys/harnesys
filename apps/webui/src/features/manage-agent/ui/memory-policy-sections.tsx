import { DEFAULT_MEMORY_POLICY } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { clampPolicyNumber, type PolicyNumberKey } from './memory-policy-bounds';
import { ModelSelect } from './model-select';

export type PolicyPatch = (partial: Record<string, unknown>) => void;

export interface PolicySectionProps {
  policy: Record<string, unknown>;
  patch: PolicyPatch;
  disabled?: boolean;
}

export const MEMORY_EMBEDDINGS_HINT =
  'Add a model with Kind = Embedding in Models to enable memory retrieval.';

export function MemoryConsolidationSection({ policy, patch }: PolicySectionProps) {
  return (
    <PolicySection title="Consolidation">
      <SwitchRow
        id="agent-memory-consolidate"
        label="Consolidate facts after runs"
        description="Extracts and reconciles facts after each run. Off = keep memories as written."
        checked={policyBool(policy, 'consolidate', DEFAULT_MEMORY_POLICY.consolidate)}
        onCheckedChange={(next) => patch({ consolidate: next })}
      />
      <Field>
        <FieldLabel htmlFor="agent-memory-consolidate-model">Consolidation model</FieldLabel>
        <ModelSelect
          id="agent-memory-consolidate-model"
          value={policyString(policy, 'consolidateModelId')}
          emptyLabel="Inherit agent model"
          triggerClassName="w-full"
          onChange={(next) => patch({ consolidateModelId: next ?? undefined })}
        />
        <FieldDescription className="text-[11px] leading-snug">
          Model for fact extraction and reconcile. Empty inherits the agent model.
        </FieldDescription>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <PolicyNumber
          id="agent-memory-consolidate-min-confidence"
          name="consolidateMinConfidence"
          label="Min confidence"
          description="Drop extraction/reconcile/reflect decisions below this confidence. 0 disables it."
          value={policyNumber(policy, 'consolidateMinConfidence')}
          fallback={DEFAULT_MEMORY_POLICY.consolidateMinConfidence}
          step={0.05}
          onCommit={(next) => patch({ consolidateMinConfidence: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-extract-max-events"
          name="extractMaxEvents"
          label="Max events per extraction"
          description="Conversation events sent to extraction per pass. Default 200."
          value={policyNumber(policy, 'extractMaxEvents')}
          fallback={DEFAULT_MEMORY_POLICY.extractMaxEvents}
          onCommit={(next) => patch({ extractMaxEvents: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-extract-max-input-chars"
          name="extractMaxInputChars"
          label="Max extraction input chars"
          description="Character cap on extraction event text. 0 = no limit."
          value={policyNumber(policy, 'extractMaxInputChars')}
          fallback={DEFAULT_MEMORY_POLICY.extractMaxInputChars}
          onCommit={(next) => patch({ extractMaxInputChars: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-reconcile-facts-limit"
          name="reconcileFactsLimit"
          label="Reconcile facts limit"
          description="Existing facts sent to reconcile. Default 100."
          value={policyNumber(policy, 'reconcileFactsLimit')}
          fallback={DEFAULT_MEMORY_POLICY.reconcileFactsLimit}
          onCommit={(next) => patch({ reconcileFactsLimit: next ?? undefined })}
        />
      </div>
    </PolicySection>
  );
}

export function MemoryReflectSection({ policy, patch }: PolicySectionProps) {
  return (
    <PolicySection title="Reflect">
      <SwitchRow
        id="agent-memory-reflect"
        label="Reflect into long-term memory"
        description="Periodically synthesize session facts into long-term memory."
        checked={policyBool(policy, 'reflect', false)}
        onCheckedChange={(next) => patch({ reflect: next })}
      />
      <PolicyNumber
        id="agent-memory-reflect-interval"
        name="reflectInterval"
        label="Reflect interval (hours)"
        description="Hours between reflect passes. Default 24."
        value={policyNumber(policy, 'reflectInterval')}
        fallback={DEFAULT_MEMORY_POLICY.reflectInterval}
        onCommit={(next) => patch({ reflectInterval: next ?? undefined })}
      />
      <div className="grid grid-cols-2 gap-2">
        <PolicyNumber
          id="agent-memory-reflect-facts-limit"
          name="reflectFactsLimit"
          label="Reflect facts limit"
          description="Session and long facts loaded per reflect pass. Default 100."
          value={policyNumber(policy, 'reflectFactsLimit')}
          fallback={DEFAULT_MEMORY_POLICY.reflectFactsLimit}
          onCommit={(next) => patch({ reflectFactsLimit: next ?? undefined })}
        />
        <PolicyNumber
          id="agent-memory-reflect-episodic-limit"
          name="reflectEpisodicLimit"
          label="Reflect episodic limit"
          description="Episodic hits loaded per reflect pass. Default 50."
          value={policyNumber(policy, 'reflectEpisodicLimit')}
          fallback={DEFAULT_MEMORY_POLICY.reflectEpisodicLimit}
          onCommit={(next) => patch({ reflectEpisodicLimit: next ?? undefined })}
        />
      </div>
    </PolicySection>
  );
}

export function PolicySection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {title}
      </p>
      {hint ? <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p> : null}
      <FieldGroup className="gap-2">{children}</FieldGroup>
    </section>
  );
}

export function SwitchRow({
  id,
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (next: boolean) => void;
}) {
  return (
    <Field
      orientation="horizontal"
      className="items-center justify-between gap-4 rounded-lg border px-3 py-2"
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <FieldLabel htmlFor={id} className="font-normal text-sm">
          {label}
        </FieldLabel>
        <FieldDescription className="text-[11px] text-muted-foreground leading-snug">
          {description}
        </FieldDescription>
      </div>
      <Switch
        id={id}
        size="sm"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </Field>
  );
}

export function PolicyNumber({
  id,
  name,
  label,
  description,
  value,
  fallback,
  step,
  disabled,
  onCommit,
}: {
  id: string;
  name: PolicyNumberKey;
  label: string;
  description: string;
  value: number | null;
  fallback: number;
  step?: number;
  disabled?: boolean;
  onCommit: (next: number | null) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        step={step}
        placeholder={String(fallback)}
        value={value === null ? '' : String(value)}
        disabled={disabled}
        onChange={(event) => {
          const raw = event.target.value.trim();
          if (raw === '') {
            onCommit(null);
            return;
          }
          const next = Number(raw);
          if (Number.isFinite(next)) {
            onCommit(clampPolicyNumber(name, step === undefined ? Math.trunc(next) : next));
          }
        }}
      />
      <FieldDescription className="text-[11px] leading-snug">{description}</FieldDescription>
    </Field>
  );
}

export function policyBool(
  policy: Record<string, unknown>,
  name: string,
  fallback: boolean,
): boolean {
  const raw = policy[name];
  return typeof raw === 'boolean' ? raw : fallback;
}

export function policyNumber(policy: Record<string, unknown>, name: string): number | null {
  const raw = policy[name];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function policyString(policy: Record<string, unknown>, name: string): string | null {
  const raw = policy[name];
  return typeof raw === 'string' ? raw : null;
}
