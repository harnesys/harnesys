import type { EvalTrialReport } from '@harnesys/contracts';
import { PlayIcon, RefreshCwIcon, SquareIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';
import { useGradeEvalTrial, useRetryEvalTrial } from '../model/use-eval-lab';

function gradeButtonTitle(hasCriteria: boolean, runStatus: string | undefined): string {
  if (!hasCriteria) {
    return 'No grading criteria for this prompt test';
  }
  if (runStatus === 'completed') {
    return 'Run checker/judge grading for this trial';
  }
  return 'Only completed runs can be graded';
}

export function EvalTrialActions({
  orgId,
  benchId,
  trial,
  pendingCancelId,
  onCancelParticipant,
  hasCriteria = true,
}: {
  orgId: string;
  benchId: string;
  trial: EvalTrialReport;
  pendingCancelId: string | null;
  onCancelParticipant: (participantId: string) => void;
  hasCriteria?: boolean;
}) {
  const retry = useRetryEvalTrial(orgId, benchId);
  const grade = useGradeEvalTrial(orgId, benchId);
  const latestRun = trial.trial.latestRun;
  const active =
    latestRun !== null &&
    (latestRun.status === 'queued' ||
      latestRun.status === 'pending' ||
      latestRun.status === 'running');
  const cancelling = pendingCancelId === trial.trial.participantId;

  const handleRetry = () => {
    retry.mutate(trial.trial.id, {
      onSuccess: () => toast.add({ title: 'Trial retry started' }),
      onError: (caught: unknown) =>
        toast.add({
          title: 'Could not retry trial',
          description: caught instanceof Error ? caught.message : 'Request failed',
        }),
    });
  };

  const handleGrade = () => {
    grade.mutate(trial.trial.id, {
      onSuccess: (result) =>
        toast.add({
          title: result.gradedCount > 0 ? 'Trial graded' : 'Nothing to grade',
          description: `Graded ${result.gradedCount}, skipped ${result.skippedCount}`,
        }),
      onError: (caught: unknown) =>
        toast.add({
          title: 'Could not grade trial',
          description: caught instanceof Error ? caught.message : 'Request failed',
        }),
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={retry.isPending || active}
        title={active ? 'Wait for the active run to settle' : 'Run this trial again'}
        onClick={handleRetry}
      >
        <PlayIcon />
        {retry.isPending ? 'Starting…' : 'Retry trial'}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!hasCriteria || grade.isPending || latestRun?.status !== 'completed'}
        title={gradeButtonTitle(hasCriteria, latestRun?.status)}
        onClick={handleGrade}
      >
        <RefreshCwIcon />
        {grade.isPending ? 'Grading…' : 'Grade / regrade'}
      </Button>
      {active ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={cancelling}
          onClick={() => onCancelParticipant(trial.trial.participantId)}
        >
          <SquareIcon />
          {cancelling ? 'Cancelling…' : 'Cancel participant run'}
        </Button>
      ) : null}
    </div>
  );
}
