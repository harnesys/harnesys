import type {
  AgentPublic,
  EvalBenchStatus,
  EvalParticipantView,
  EvalRunError,
  EvalRunStatus,
  EvalVariantView,
} from '@harnesys/contracts';
import {
  CopyIcon,
  ExternalLinkIcon,
  MoreHorizontalIcon,
  PlayIcon,
  RocketIcon,
  Settings2Icon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import {
  evalRunError,
  runStatusBadgeClass,
  runStatusLabel,
  terminalRunStatus,
} from '../model/eval-format';
import type { EvalRunTranscript } from '../model/use-eval-stream';
import { EvalColumnSummary, EvalParticipantKindBadge } from './eval-column-summary';
import { EvalStatsBar } from './eval-stats-bar';
import { EvalTranscript } from './eval-transcript';

function runButtonTitle(benchRunning: boolean, hasRun: boolean): string {
  if (benchRunning) {
    return 'Wait for active runs to finish';
  }
  return hasRun ? 'Run this column again' : 'Use Start all to run this column';
}

function placeholderFor(status: EvalRunStatus | null): string {
  if (status === null) {
    return 'No runs yet. Start all or run this column.';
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
  transcript,
  benchStatus,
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
  onPromote,
}: {
  orgId: string;
  participant: EvalParticipantView;
  transcript: EvalRunTranscript | undefined;
  benchStatus: EvalBenchStatus;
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
  onPromote: (variant: EvalVariantView) => void;
}) {
  const run = participant.latestRun;
  const benchRunning = benchStatus === 'running';
  const runActive =
    run?.status === 'queued' || run?.status === 'pending' || run?.status === 'running';
  const terminal = transcript?.terminal ?? null;
  const error = evalRunError(run ?? null, terminal);
  const live = Boolean(
    (run?.status === 'pending' || run?.status === 'running') && terminal === null,
  );
  const threadId = participant.target.kind === 'external' ? null : (run?.threadId ?? null);
  const status = run?.status ?? terminalRunStatus(terminal);
  const canRemove = participant.runs.length === 0 && !benchRunning && !pendingRemove;
  const canRun = !runActive && !pendingRun && !benchRunning && run !== null;
  const canDuplicate = !benchRunning && !pendingRemove;

  return (
    <section
      aria-label={`${participant.label} column`}
      className="flex min-h-0 min-w-[320px] flex-1 basis-0 flex-col rounded-xl border bg-sidebar/25"
      data-testid={`eval-column-${participant.id}`}
    >
      {/* The header's blank area opens settings; its own buttons stop propagation. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: header click is a pointer convenience; every action also has a real button */}
      <header
        className="flex h-8 shrink-0 items-center gap-1.5 px-3"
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
          className="min-w-0 flex-1 truncate text-left font-medium text-foreground text-xs hover:underline"
          title={`${participant.label} — open settings in sidebar`}
          onClick={() => onSettings(participant.id)}
        >
          {participant.label}
        </button>
        <EvalParticipantKindBadge target={participant.target} />
        {runActive ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 gap-1 px-1.5 text-[11px]"
            disabled={pendingCancel}
            title="Cancel this column"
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
            title={runButtonTitle(benchRunning, run !== null)}
            onClick={() => onRun(participant.id)}
          >
            <PlayIcon className="size-3" />
            {run ? 'Retry' : 'Run'}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          disabled={!canDuplicate}
          title={benchRunning ? 'Wait for active runs to finish' : `Duplicate ${participant.label}`}
          aria-label={`Duplicate ${participant.label}`}
          data-testid={`eval-column-duplicate-${participant.id}`}
          onClick={() => onDuplicate(participant.id)}
        >
          <CopyIcon className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-6 text-muted-foreground hover:text-foreground"
          title="Column settings"
          aria-label={`Settings for ${participant.label}`}
          data-testid={`eval-column-settings-${participant.id}`}
          onClick={() => onSettings(participant.id)}
        >
          <Settings2Icon className="size-3.5" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-6 text-muted-foreground hover:text-foreground"
                title="Column actions"
                aria-label={`Actions for ${participant.label}`}
              />
            }
          >
            <MoreHorizontalIcon className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem className="text-xs" onClick={() => onSettings(participant.id)}>
              <Settings2Icon className="size-3.5" />
              Column settings
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-xs"
              disabled={!canDuplicate}
              onClick={() => onDuplicate(participant.id)}
            >
              <CopyIcon className="size-3.5" />
              Duplicate column
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-xs"
              disabled={!canRemove}
              onClick={() => {
                if (canRemove) {
                  onRemove(participant.id);
                }
              }}
            >
              <Trash2Icon className="size-3.5" />
              {participant.runs.length > 0 ? 'Remove (has runs)' : 'Remove column'}
            </DropdownMenuItem>
            {threadId ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-xs"
                  render={<Link to={studioPath.thread(orgId, orgId, threadId)} />}
                >
                  <ExternalLinkIcon className="size-3.5" />
                  Open thread
                </DropdownMenuItem>
              </>
            ) : null}
            {variant ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-xs" onClick={() => onPromote(variant)}>
                  <RocketIcon className="size-3.5" />
                  Promote to agent
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <EvalColumnSummary
        orgId={orgId}
        participantTarget={participant.target}
        label={participant.label}
        agent={agent}
        variant={variant}
        baseAgent={baseAgent}
        agentPending={agentsPending}
        variantPending={variantsPending}
        statusBadge={
          <Badge
            variant="outline"
            className={`h-4 px-1.5 py-0 text-[10px] ${runStatusBadgeClass(status)}`}
          >
            {runStatusLabel(status)}
          </Badge>
        }
        onOpen={() => onSettings(participant.id)}
      />
      {error ? <ErrorNotice error={error} /> : null}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <EvalTranscript
          items={transcript?.items ?? []}
          finalText={transcript?.finalText || run?.finalText || null}
          live={live}
          placeholder={placeholderFor(run?.status ?? null)}
        />
      </div>
      <EvalStatsBar
        run={run ?? null}
        liveStats={transcript?.stats ?? null}
        terminal={terminal}
        showTrialMeta={showTrialMeta}
      />
    </section>
  );
}
