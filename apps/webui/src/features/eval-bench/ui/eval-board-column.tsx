import type {
  AgentPublic,
  EvalBenchStatus,
  EvalExperimentReport,
  EvalParticipantView,
  EvalRunError,
  EvalRunStatus,
  EvalVariantView,
  EvalVerdict,
} from '@harnesys/contracts';
import { BotIcon, LayersIcon, PlayIcon, SquareIcon } from 'lucide-react';
import { AgentRecordAvatar, toClientAgentFromPublic } from '@/entities/agent';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { evalRunError, runStatusBadgeClass, runStatusLabel } from '../model/eval-format';
import type { EvalRunTranscript } from '../model/use-eval-stream';
import { EvalColumnMenu } from './eval-column-menu';
import { EvalColumnDetailsPopover } from './eval-column-summary';
import { EvalColumnTrialBar, useColumnRunSelection } from './eval-column-trial-bar';
import { EvalRunnerLogo } from './eval-runner-logo';
import { EvalStatsBar } from './eval-stats-bar';
import { EvalTranscript } from './eval-transcript';

function placeholderFor(status: EvalRunStatus | null): string {
  if (status === null) {
    return 'No runs yet.';
  }
  if (status === 'queued') {
    return 'Queued — waiting for a free slot.';
  }
  if (status === 'pending') {
    return 'Waiting to start…';
  }
  if (status === 'running') {
    return 'Waiting for output…';
  }
  if (status === 'completed') {
    return 'No transcript content.';
  }
  if (status === 'cancelled') {
    return 'Run cancelled.';
  }
  if (status === 'timed_out') {
    return 'Run timed out.';
  }
  return 'Run failed.';
}

function ParticipantIdentity({
  participant,
  agent,
  baseAgent,
}: {
  participant: EvalParticipantView;
  agent: AgentPublic | null;
  baseAgent: AgentPublic | null;
}) {
  const target = participant.target;
  if (target.kind === 'external') {
    return (
      <span className="flex size-5 shrink-0 items-center justify-center">
        <EvalRunnerLogo runnerId={target.runnerId} className="size-4" />
      </span>
    );
  }
  let displayAgent: AgentPublic | null = null;
  if (target.kind === 'agent') {
    displayAgent = agent;
  } else if (target.kind === 'variant') {
    displayAgent = baseAgent;
  }
  if (displayAgent) {
    const record = toClientAgentFromPublic(displayAgent);
    return (
      <AgentRecordAvatar
        agent={record}
        size="sm"
        title={record.name}
        className="size-5 text-[9px]"
      />
    );
  }
  return (
    <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
      {target.kind === 'variant' ? (
        <LayersIcon className="size-3.5" />
      ) : (
        <BotIcon className="size-3.5" />
      )}
    </span>
  );
}

function ErrorNotice({ error }: { error: EvalRunError }) {
  return (
    <div className="mx-3 mt-2 shrink-0 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs">
      <div className="font-mono text-[10px] text-destructive">{error.code}</div>
      <div className="mt-0.5 whitespace-pre-wrap break-words text-destructive/90">
        {error.message}
      </div>
    </div>
  );
}

export function EvalBoardColumn({
  orgId,
  participant,
  transcripts,
  report,
  verdict,
  benchStatus,
  benchRepeatCount,
  hasSuite,
  showTrialMeta,
  agent,
  variant,
  baseAgent,
  agentsPending,
  variantsPending,
  pendingRun,
  pendingCancel,
  pendingRemove,
  onRun,
  onCancel,
  onRemove,
  onSettings,
  onDuplicate,
  onDuplicateAndCustomize,
  onPromote,
  onSetWinner,
}: {
  orgId: string;
  participant: EvalParticipantView;
  transcripts: Record<string, EvalRunTranscript>;
  report: EvalExperimentReport | null;
  verdict: EvalVerdict;
  benchStatus: EvalBenchStatus;
  benchRepeatCount: number;
  hasSuite: boolean;
  showTrialMeta: boolean;
  agent: AgentPublic | null;
  variant: EvalVariantView | null;
  baseAgent: AgentPublic | null;
  agentsPending: boolean;
  variantsPending: boolean;
  pendingRun: boolean;
  pendingCancel: boolean;
  pendingRemove: boolean;
  onRun: (participantId: string) => void;
  onCancel: (participantId: string) => void;
  onRemove: (participantId: string) => void;
  onSettings: (participantId: string) => void;
  onDuplicate: (participantId: string) => void;
  onDuplicateAndCustomize: (participantId: string) => void;
  onPromote: (variant: EvalVariantView) => void;
  onSetWinner: (participantId: string) => void;
}) {
  const latestRun = participant.latestRun;
  const benchRunning = benchStatus === 'running';
  const latestActive = participant.runs.some(
    (run) => run.status === 'queued' || run.status === 'pending' || run.status === 'running',
  );
  const {
    activeRun,
    trialGroups,
    activeTrialKey,
    selectedGroup,
    selectedRun,
    selectTrial,
    selectRun,
  } = useColumnRunSelection(participant);
  const transcript = selectedRun ? transcripts[selectedRun.id] : undefined;
  const terminal = transcript?.terminal ?? null;
  const error = evalRunError(selectedRun ?? null, terminal);
  const live = Boolean(
    (selectedRun?.status === 'pending' || selectedRun?.status === 'running') && terminal === null,
  );
  const threadId = selectedRun?.threadId ?? activeRun?.threadId ?? latestRun?.threadId ?? null;
  const status = (activeRun ?? latestRun)?.status ?? null;
  const canRemove = participant.runs.length === 0 && !benchRunning && !pendingRemove;
  const canRun = !latestActive && !pendingRun;
  const canDuplicate = !benchRunning && !pendingRemove;
  const runLabel = latestRun ? 'Run again' : 'Run';
  const runTitle = latestRun ? 'Run this participant again' : 'Run this participant';

  return (
    <section
      aria-label={`${participant.label} participant`}
      className="flex min-h-0 min-w-[320px] flex-1 basis-0 flex-col rounded-xl border bg-sidebar/25"
      data-testid={`eval-column-${participant.id}`}
    >
      {/* The header's blank area opens settings; its own buttons stop propagation. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: header click is a pointer convenience; every action also has a real button */}
      <header
        className="flex h-9 shrink-0 items-center gap-1.5 px-3"
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (target.closest('button, a, [role="menuitem"]')) {
            return;
          }
          onSettings(participant.id);
        }}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium text-foreground text-xs hover:underline"
          title={`${participant.label} — open participant settings`}
          onClick={() => onSettings(participant.id)}
        >
          <ParticipantIdentity participant={participant} agent={agent} baseAgent={baseAgent} />
          <span className="min-w-0 truncate">{participant.label}</span>
        </button>
        <Badge
          variant="outline"
          className={`h-4 shrink-0 px-1.5 py-0 text-[10px] ${runStatusBadgeClass(status)}`}
        >
          {runStatusLabel(status)}
        </Badge>
        <EvalColumnDetailsPopover
          participantId={participant.id}
          orgId={orgId}
          participantTarget={participant.target}
          label={participant.label}
          agent={agent}
          variant={variant}
          baseAgent={baseAgent}
          agentPending={agentsPending}
          variantPending={variantsPending}
          onEditSettings={() => onSettings(participant.id)}
        />
        {latestActive ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 gap-1 px-1.5 text-[11px]"
            disabled={pendingCancel}
            title="Cancel this participant"
            data-testid={`eval-column-cancel-${participant.id}`}
            onClick={() => onCancel(participant.id)}
          >
            <SquareIcon className="size-3" />
            Cancel
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 gap-1 px-1.5 text-[11px]"
            disabled={!canRun}
            title={runTitle}
            data-testid={`eval-column-run-${participant.id}`}
            onClick={() => onRun(participant.id)}
          >
            <PlayIcon className="size-3" />
            {runLabel}
          </Button>
        )}
        <EvalColumnMenu
          orgId={orgId}
          participant={participant}
          variant={variant}
          canDuplicate={canDuplicate}
          canRemove={canRemove}
          onSettings={onSettings}
          onDuplicate={onDuplicate}
          onDuplicateAndCustomize={onDuplicateAndCustomize}
          onRemove={onRemove}
          onPromote={onPromote}
          threadId={threadId}
        />
      </header>
      <EvalColumnTrialBar
        participantId={participant.id}
        latestRunStatus={status}
        trialGroups={trialGroups}
        activeTrialKey={activeTrialKey}
        selectedGroup={selectedGroup}
        selectedRun={selectedRun}
        report={report}
        benchRepeatCount={benchRepeatCount}
        hasSuite={hasSuite}
        showTrialMeta={showTrialMeta}
        verdict={verdict}
        benchStatus={benchStatus}
        onSelectTrial={selectTrial}
        onSelectRun={selectRun}
        onSetWinner={onSetWinner}
      />
      {error ? <ErrorNotice error={error} /> : null}
      {participant.runs.length === 0 ? (
        <div
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
          data-testid="eval-column-empty"
        >
          <p className="max-w-56 text-muted-foreground text-xs leading-relaxed">
            No runs yet. Run this participant to see its transcript and stats.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pendingRun}
            onClick={() => onRun(participant.id)}
          >
            <PlayIcon className="size-3.5" />
            Run this participant
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <EvalTranscript
            items={transcript?.items ?? []}
            finalText={transcript?.finalText || selectedRun?.finalText || null}
            live={live}
            placeholder={placeholderFor(selectedRun?.status ?? null)}
          />
        </div>
      )}
      {selectedRun ? (
        <EvalStatsBar
          run={selectedRun}
          liveStats={transcript?.stats ?? null}
          terminal={terminal}
          showTrialMeta={showTrialMeta}
        />
      ) : null}
    </section>
  );
}
