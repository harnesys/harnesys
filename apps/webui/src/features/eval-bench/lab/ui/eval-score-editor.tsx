import { EVAL_MAX_NOTES_CHARS } from '@harnesys/contracts';
import { useId, useState } from 'react';
import type { EvalTrialScoresView } from '@/shared/api/eval-lab';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { useRecordHumanEvalScore } from '../model/use-eval-lab';

const OUTCOME_OPTIONS = [
  { value: 'unset', label: 'Not set (score only)' },
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Failed' },
];

export function EvalScoreEditor({
  orgId,
  benchId,
  trial,
  participantLabel,
  initialCriterionKey,
  onClose,
}: {
  orgId: string;
  benchId: string;
  trial: EvalTrialScoresView;
  participantLabel: string;
  initialCriterionKey?: string;
  onClose: () => void;
}) {
  const mutation = useRecordHumanEvalScore(orgId, benchId);
  const criteriaKeys = [
    ...new Set([
      ...trial.summary.criteria.map((criterion) => criterion.criterionKey),
      '__overall__',
    ]),
  ];
  const [criterionKey, setCriterionKey] = useState(
    initialCriterionKey && criteriaKeys.includes(initialCriterionKey)
      ? initialCriterionKey
      : (criteriaKeys[0] ?? '__overall__'),
  );
  const [outcome, setOutcome] = useState('unset');
  const [score, setScore] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const notesId = useId();
  const scoreId = useId();

  const submit = () => {
    let parsedScore: number | undefined;
    if (score.trim().length > 0) {
      parsedScore = Number(score.trim());
      if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 1) {
        setError('Score must be a number between 0 and 1');
        return;
      }
    }
    let passed: boolean | undefined;
    if (outcome === 'passed') {
      passed = true;
    } else if (outcome === 'failed') {
      passed = false;
    }
    if (passed === undefined && parsedScore === undefined) {
      setError('Choose passed/failed or enter a numeric score');
      return;
    }
    setError(null);
    mutation.mutate(
      {
        trialId: trial.trialId,
        body: {
          criterionKey,
          notes,
          ...(passed === undefined ? {} : { passed }),
          ...(parsedScore === undefined ? {} : { score: parsedScore }),
        },
      },
      {
        onSuccess: () => {
          toast.add({
            title: 'Human score recorded',
            description: `${participantLabel} · ${trial.caseId} · repeat ${trial.repeatIndex}`,
          });
          onClose();
        },
        onError: (caught: unknown) => {
          setError(caught instanceof Error ? caught.message : 'Could not record human score');
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-lg" data-testid="eval-human-score-dialog">
        <DialogHeader>
          <DialogTitle>Human override score</DialogTitle>
          <DialogDescription>
            {participantLabel} · case {trial.caseId} · repeat {trial.repeatIndex}. Human scores are
            append-only and take precedence by default; the effective resolution is recalculated by
            the server.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                Criterion
              </span>
              <Select
                items={criteriaKeys.map((key) => ({ value: key, label: key }))}
                value={criterionKey}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setCriterionKey(value);
                  }
                }}
              >
                <SelectTrigger className="w-full" aria-label="Human score criterion">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {criteriaKeys.map((key) => (
                    <SelectItem key={key} value={key}>
                      {key}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                Outcome
              </span>
              <Select
                items={OUTCOME_OPTIONS}
                value={outcome}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setOutcome(value);
                  }
                }}
              >
                <SelectTrigger className="w-full" aria-label="Human score outcome">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {OUTCOME_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <label htmlFor={scoreId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
              Score (0–1, optional)
            </span>
            <Input
              id={scoreId}
              type="number"
              min={0}
              max={1}
              step="0.01"
              value={score}
              onChange={(event) => setScore(event.target.value)}
              placeholder="e.g. 0.8"
            />
          </label>
          <label htmlFor={notesId} className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
              Notes
            </span>
            <Textarea
              id={notesId}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={EVAL_MAX_NOTES_CHARS}
              className="max-h-40 min-h-20"
              placeholder="Why this score was recorded"
            />
          </label>
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={mutation.isPending} onClick={submit}>
            {mutation.isPending ? 'Recording…' : 'Record override'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
