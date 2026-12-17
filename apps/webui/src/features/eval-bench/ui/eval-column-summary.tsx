import type { AgentPublic, EvalParticipantTarget, EvalVariantView } from '@harnesys/contracts';
import { BotIcon, TerminalIcon } from 'lucide-react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { Badge } from '@/shared/ui/badge';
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
    <div className="flex min-w-0 items-baseline gap-1.5 text-[11px] leading-4">
      <span className="shrink-0 text-muted-foreground/70">{label}</span>
      <span className="min-w-0 truncate font-medium text-foreground/85" title={value}>
        {value}
      </span>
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

export function EvalColumnSummary({
  orgId,
  participantTarget,
  label,
  agent,
  variant,
  baseAgent,
  agentPending,
  variantPending,
  statusBadge,
  onOpen,
}: {
  orgId: string;
  participantTarget: EvalParticipantTarget;
  label: string;
  agent: AgentPublic | null;
  variant: EvalVariantView | null;
  baseAgent: AgentPublic | null;
  agentPending: boolean;
  variantPending: boolean;
  statusBadge?: ReactNode;
  onOpen?: () => void;
}) {
  const agentTools = useEvalAgentToolsSummary(orgId, agent);
  const variantTools = useEvalVariantToolsSummary(orgId, variant, baseAgent);
  const agentModeText = useEvalModeText(orgId, agent?.defaultModeId);
  const variantModeText = useEvalModeText(orgId, variant?.snapshot.defaultModeId);
  const nestedInteractive = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    return Boolean(target.closest('button, a, summary, details, input, select, textarea'));
  };
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (!onOpen || nestedInteractive(event)) {
      return;
    }
    onOpen();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!onOpen || event.key !== 'Enter' || nestedInteractive(event)) {
      return;
    }
    event.preventDefault();
    onOpen();
  };
  const interactiveProps = onOpen
    ? { role: 'button' as const, tabIndex: 0, onClick: handleClick, onKeyDown: handleKeyDown }
    : {};
  if (participantTarget.kind === 'external') {
    const summary = externalTargetSummary(participantTarget);
    return (
      <section
        className="h-28 shrink-0 cursor-pointer overflow-y-auto border-b bg-card/35 px-3 py-2 hover:bg-muted/20"
        data-testid="eval-column-summary"
        {...interactiveProps}
      >
        <div className="flex flex-col gap-1">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <FieldRow label="Runner" value={label} />
            {statusBadge ? <span className="shrink-0">{statusBadge}</span> : null}
          </div>
          <FieldRow label="Model" value={participantTarget.model ?? 'Runner default'} />
          {participantTarget.effort ? (
            <FieldRow label="Effort" value={participantTarget.effort} />
          ) : null}
          {participantTarget.variant ? (
            <FieldRow label="Variant" value={participantTarget.variant} />
          ) : null}
          {!summary ? (
            <span className="text-[11px] text-muted-foreground">
              Runner defaults for all options
            </span>
          ) : null}
        </div>
      </section>
    );
  }
  if (participantTarget.kind === 'agent') {
    return (
      <section
        className="h-28 shrink-0 cursor-pointer overflow-y-auto border-b bg-card/35 px-3 py-2 hover:bg-muted/20"
        data-testid="eval-column-summary"
        {...interactiveProps}
      >
        {agent ? (
          <div className="flex flex-col gap-1">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <FieldRow label="Agent" value={agent.name} />
              {statusBadge ? <span className="shrink-0">{statusBadge}</span> : null}
            </div>
            <FieldRow label="Role" value={agent.role} />
            <FieldRow label="Model" value={modelRefText(agentModelRef(agent))} />
            <FieldRow label="Mode" value={agentModeText} />
            <FieldRow label="Tools" value={agentTools.text} />
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {agentPending ? 'Loading agent settings…' : 'Agent settings unavailable.'}
          </p>
        )}
      </section>
    );
  }
  return (
    <section
      className="h-28 shrink-0 cursor-pointer overflow-y-auto border-b bg-card/35 px-3 py-2 hover:bg-muted/20"
      data-testid="eval-column-summary"
      {...interactiveProps}
    >
      {variant ? (
        <div className="flex flex-col gap-1">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <FieldRow
              label="Customized from"
              value={baseAgent ? baseAgent.name : 'Agent settings'}
            />
            {statusBadge ? <span className="shrink-0">{statusBadge}</span> : null}
          </div>
          <FieldRow label="Role" value={variant.snapshot.role} />
          <FieldRow label="Model" value={variantModelText(variant)} />
          <FieldRow label="Mode" value={variantModeText} />
          <FieldRow label="Tools" value={variantTools.text} />
          <VariantDiffBlock variant={variant} baseAgent={baseAgent} />
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {variantPending ? 'Loading column settings…' : 'Column settings unavailable.'}
        </p>
      )}
    </section>
  );
}
