import type { AgentPublic, EvalParticipantTarget, EvalVariantView } from '@harnesys/contracts';
import { BotIcon, Settings2Icon, TerminalIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { baseVariantDraft, variantDraftFromVariant } from '../lab/model/lab-patch';
import { diffVariantDrafts, variantPatchLabels } from '../lab/model/lab-variant-diff';
import { EvalLabDraftDiff } from '../lab/ui/eval-lab-draft-diff';
import {
  agentModelRef,
  externalTargetSummary,
  modelRefText,
  variantModelText,
} from '../model/eval-model';
import {
  useEvalAgentToolsSummary,
  useEvalModeText,
  useEvalVariantToolsSummary,
} from '../model/eval-tools-summary';

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2 text-[11px] leading-4">
      <span className="w-20 shrink-0 text-muted-foreground/70">{label}</span>
      <span className="min-w-0 break-words font-medium text-foreground/85">{value}</span>
    </div>
  );
}

function ParticipantTypeBadge({ target }: { target: EvalParticipantTarget }) {
  if (target.kind === 'external') {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        External
      </Badge>
    );
  }
  if (target.kind === 'variant') {
    return (
      <Badge variant="outline" className="border-status-warn/30 text-status-warn">
        Customized
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      Agent
    </Badge>
  );
}

export function EvalParticipantKindBadge({ target }: { target: EvalParticipantTarget }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {target.kind === 'external' ? (
        <TerminalIcon className="size-3 text-muted-foreground" />
      ) : (
        <BotIcon className="size-3 text-muted-foreground" />
      )}
      <ParticipantTypeBadge target={target} />
    </span>
  );
}

function VariantDiffBlock({
  variant,
  baseAgent,
}: {
  variant: EvalVariantView;
  baseAgent: AgentPublic | null;
}) {
  const labels = variantPatchLabels(variant);
  if (baseAgent) {
    const baseDraft = baseVariantDraft(baseAgent);
    const draft = variantDraftFromVariant(variant);
    const changes = diffVariantDrafts(baseDraft, draft);
    if (changes.length === 0) {
      return null;
    }
    return (
      <div className="mt-1">
        <EvalLabDraftDiff
          base={baseDraft}
          draft={draft}
          baseLabel={baseAgent.name}
          defaultOpen={false}
        />
      </div>
    );
  }
  if (labels.length === 0) {
    return null;
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide">Changed</span>
      {labels.map((item) => (
        <Badge
          key={item}
          variant="outline"
          className="border-status-warn/30 bg-status-warn/10 text-[10px] text-status-warn"
        >
          {item}
        </Badge>
      ))}
    </div>
  );
}

function EvalColumnDetailsBody({
  orgId,
  participantTarget,
  label,
  agent,
  variant,
  baseAgent,
  agentPending,
  variantPending,
  onEditSettings,
}: {
  orgId: string;
  participantTarget: EvalParticipantTarget;
  label: string;
  agent: AgentPublic | null;
  variant: EvalVariantView | null;
  baseAgent: AgentPublic | null;
  agentPending: boolean;
  variantPending: boolean;
  onEditSettings?: () => void;
}) {
  const agentTools = useEvalAgentToolsSummary(orgId, agent);
  const variantTools = useEvalVariantToolsSummary(orgId, variant, baseAgent);
  const agentModeText = useEvalModeText(orgId, agent?.defaultModeId);
  const variantModeText = useEvalModeText(orgId, variant?.snapshot.defaultModeId);

  let fields: ReactNode;
  if (participantTarget.kind === 'external') {
    const summary = externalTargetSummary(participantTarget);
    fields = (
      <div className="flex flex-col gap-1.5">
        <FieldRow label="Runner" value={label} />
        <FieldRow label="Model" value={participantTarget.model ?? 'Runner default'} />
        {participantTarget.effort ? (
          <FieldRow label="Effort" value={participantTarget.effort} />
        ) : null}
        {participantTarget.variant ? (
          <FieldRow label="Variant" value={participantTarget.variant} />
        ) : null}
        {!summary ? (
          <span className="text-[11px] text-muted-foreground">Runner defaults for all options</span>
        ) : null}
      </div>
    );
  } else if (participantTarget.kind === 'agent') {
    fields = agent ? (
      <div className="flex flex-col gap-1.5">
        <FieldRow label="Agent" value={agent.name} />
        <FieldRow label="Role" value={agent.role} />
        <FieldRow label="Model" value={modelRefText(agentModelRef(agent))} />
        <FieldRow label="Mode" value={agentModeText} />
        <FieldRow label="Tools" value={agentTools.text} />
      </div>
    ) : (
      <p className="text-[11px] text-muted-foreground">
        {agentPending ? 'Loading agent settings…' : 'Agent settings unavailable.'}
      </p>
    );
  } else {
    fields = variant ? (
      <div className="flex flex-col gap-1.5">
        <FieldRow label="Customized from" value={baseAgent ? baseAgent.name : 'Agent settings'} />
        <FieldRow label="Role" value={variant.snapshot.role} />
        <FieldRow label="Model" value={variantModelText(variant)} />
        <FieldRow label="Mode" value={variantModeText} />
        <FieldRow label="Tools" value={variantTools.text} />
        <VariantDiffBlock variant={variant} baseAgent={baseAgent} />
      </div>
    ) : (
      <p className="text-[11px] text-muted-foreground">
        {variantPending ? 'Loading participant settings…' : 'Participant settings unavailable.'}
      </p>
    );
  }

  return (
    <section className="flex flex-col gap-2.5" data-testid="eval-column-summary">
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium text-xs">{label}</span>
        <EvalParticipantKindBadge target={participantTarget} />
      </div>
      {fields}
      {onEditSettings ? (
        <div className="flex justify-end border-border/60 border-t pt-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 gap-1 px-1.5 text-[11px]"
            onClick={onEditSettings}
          >
            <Settings2Icon className="size-3" />
            Edit settings
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export function EvalColumnDetailsPopover({
  participantId,
  orgId,
  participantTarget,
  label,
  agent,
  variant,
  baseAgent,
  agentPending,
  variantPending,
  onEditSettings,
}: {
  participantId: string;
  orgId: string;
  participantTarget: EvalParticipantTarget;
  label: string;
  agent: AgentPublic | null;
  variant: EvalVariantView | null;
  baseAgent: AgentPublic | null;
  agentPending: boolean;
  variantPending: boolean;
  onEditSettings?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="inline-flex shrink-0 items-center rounded-md p-0.5 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
            title="Participant details"
            aria-label={`Details for ${label}`}
            data-testid={`eval-column-details-${participantId}`}
          />
        }
      >
        <EvalParticipantKindBadge target={participantTarget} />
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" className="w-80 p-3">
        <EvalColumnDetailsBody
          orgId={orgId}
          participantTarget={participantTarget}
          label={label}
          agent={agent}
          variant={variant}
          baseAgent={baseAgent}
          agentPending={agentPending}
          variantPending={variantPending}
          onEditSettings={
            onEditSettings
              ? () => {
                  setOpen(false);
                  onEditSettings();
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}
