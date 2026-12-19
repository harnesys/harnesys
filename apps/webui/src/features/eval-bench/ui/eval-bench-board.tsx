import type {
  AgentPublic,
  EvalBenchSnapshot,
  EvalExperimentReport,
  EvalParticipantView,
  EvalVariantView,
} from '@harnesys/contracts';
import { FlaskConicalIcon, PlusIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/empty';
import type { EvalRunTranscript } from '../model/use-eval-stream';
import { EvalBoardColumn } from './eval-board-column';

interface BoardPending {
  runId: string | null;
  cancelId: string | null;
  removeId: string | null;
}

export function EvalBenchBoard({
  orgId,
  snapshot,
  participants,
  transcripts,
  report,
  showTrialMeta,
  running,
  agentsById,
  variantsById,
  agentsPending,
  variantsPending,
  pending,
  onAddColumn,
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
  snapshot: EvalBenchSnapshot;
  participants: EvalParticipantView[];
  transcripts: Record<string, EvalRunTranscript>;
  report: EvalExperimentReport | null;
  showTrialMeta: boolean;
  running: boolean;
  agentsById: Map<string, AgentPublic>;
  variantsById: Map<string, EvalVariantView>;
  agentsPending: boolean;
  variantsPending: boolean;
  pending: BoardPending;
  onAddColumn: () => void;
  onRun: (participantId: string) => void;
  onCancel: (participantId: string) => void;
  onRemove: (participantId: string) => void;
  onSettings: (participantId: string) => void;
  onDuplicate: (participantId: string) => void;
  onDuplicateAndCustomize: (participantId: string) => void;
  onPromote: (variant: EvalVariantView) => void;
  onSetWinner: (participantId: string) => void;
}) {
  if (participants.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <Empty className="max-w-md border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FlaskConicalIcon />
            </EmptyMedia>
            <EmptyTitle>No participants yet</EmptyTitle>
            <EmptyDescription>
              {running
                ? 'This eval has no participants.'
                : 'Add at least two participants to compare agents and external runners.'}
            </EmptyDescription>
          </EmptyHeader>
          {!running ? (
            <EmptyContent>
              <Button variant="outline" size="sm" onClick={onAddColumn}>
                <PlusIcon />
                Add participant
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto p-3" data-testid="eval-board">
      {participants.map((participant) => {
        const target = participant.target;
        const agent = target.kind === 'agent' ? (agentsById.get(target.agentId) ?? null) : null;
        const variant =
          target.kind === 'variant' ? (variantsById.get(target.variantId) ?? null) : null;
        const baseAgent =
          variant?.sourceAgentId !== null && variant?.sourceAgentId !== undefined
            ? (agentsById.get(variant.sourceAgentId) ?? null)
            : null;
        return (
          <EvalBoardColumn
            key={participant.id}
            orgId={orgId}
            participant={participant}
            transcripts={transcripts}
            report={report}
            verdict={snapshot.verdict}
            benchStatus={snapshot.bench.status}
            benchRepeatCount={snapshot.bench.repeatCount}
            hasSuite={snapshot.bench.suite !== null}
            showTrialMeta={showTrialMeta}
            agent={agent}
            variant={variant}
            baseAgent={baseAgent}
            agentsPending={agentsPending}
            variantsPending={variantsPending}
            pendingRun={pending.runId === participant.id}
            pendingCancel={pending.cancelId === participant.id}
            pendingRemove={pending.removeId === participant.id}
            onRun={onRun}
            onCancel={onCancel}
            onRemove={onRemove}
            onSettings={onSettings}
            onDuplicate={onDuplicate}
            onDuplicateAndCustomize={onDuplicateAndCustomize}
            onPromote={onPromote}
            onSetWinner={onSetWinner}
          />
        );
      })}
      {!running ? (
        <button
          type="button"
          className="flex min-h-0 w-[180px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-border border-dashed bg-muted/10 p-4 text-center transition-colors hover:bg-muted/30"
          onClick={onAddColumn}
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PlusIcon className="size-4" />
          </span>
          <span className="font-medium text-xs">Add participant</span>
          {participants.length === 1 ? (
            <span className="text-[11px] text-muted-foreground">
              Add another participant to compare
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}
