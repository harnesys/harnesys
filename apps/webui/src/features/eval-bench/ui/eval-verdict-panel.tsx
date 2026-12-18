import {
  EVAL_MAX_NOTES_CHARS,
  type EvalBenchSnapshot,
  type EvalParticipantView,
  type EvalVerdictOutcome,
  type SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';

const OUTCOME_OPTIONS: Array<{ value: EvalVerdictOutcome; label: string }> = [
  { value: 'pending', label: 'No verdict (clear)' },
  { value: 'winner', label: 'Winner' },
  { value: 'tie', label: 'Tie' },
  { value: 'inconclusive', label: 'Inconclusive' },
];

function parseOutcome(value: unknown): EvalVerdictOutcome | null {
  if (value === 'pending' || value === 'winner' || value === 'tie' || value === 'inconclusive') {
    return value;
  }
  return null;
}

function eligibleWinners(participants: EvalParticipantView[]): EvalParticipantView[] {
  return participants
    .filter((participant) => participant.latestRun?.status === 'completed')
    .sort((left, right) => left.position - right.position);
}

function winnerPlaceholder(outcome: EvalVerdictOutcome, eligibleCount: number): string {
  if (outcome !== 'winner') {
    return 'Only for winner outcome';
  }
  if (eligibleCount === 0) {
    return 'No completed runs';
  }
  return 'Select winner';
}

function verdictHint(
  completed: boolean,
  outcome: EvalVerdictOutcome,
  winnerValid: boolean,
): string {
  if (!completed) {
    return 'Available after every participant has a finished run.';
  }
  if (outcome === 'winner' && !winnerValid) {
    return 'Pick a winner among participants with a completed run.';
  }
  return 'Record the outcome and notes for this eval.';
}

function saveDisabledReason(input: {
  completed: boolean;
  saving: boolean;
  outcome: EvalVerdictOutcome;
  winnerValid: boolean;
  eligibleCount: number;
}): string | null {
  if (!input.completed) {
    return 'Available after every participant has a finished run.';
  }
  if (input.saving) {
    return 'Saving verdict…';
  }
  if (input.outcome === 'winner') {
    if (input.eligibleCount === 0) {
      return 'No participant has a completed run yet.';
    }
    if (!input.winnerValid) {
      return 'Select a winner before saving.';
    }
  }
  return null;
}

function FieldLabel({ htmlFor, children }: { htmlFor: string; children: string }) {
  return (
    <label htmlFor={htmlFor} className="font-medium text-muted-foreground text-xs leading-4">
      {children}
    </label>
  );
}

export function EvalVerdictPanel({
  snapshot,
  saving,
  onSave,
  embedded = false,
}: {
  snapshot: EvalBenchSnapshot;
  saving: boolean;
  onSave: (body: SetEvalVerdictBody) => void;
  embedded?: boolean;
}) {
  const { verdict } = snapshot;
  const [outcome, setOutcome] = useState<EvalVerdictOutcome>(verdict.outcome);
  const [winnerId, setWinnerId] = useState(verdict.winnerParticipantId ?? '');
  const [notes, setNotes] = useState(verdict.notes);
  const outcomeId = useId();
  const winnerIdField = useId();
  const notesId = useId();

  useEffect(() => {
    setOutcome(verdict.outcome);
    setWinnerId(verdict.winnerParticipantId ?? '');
    setNotes(verdict.notes);
  }, [verdict.outcome, verdict.winnerParticipantId, verdict.notes]);

  const completed = snapshot.bench.status === 'completed';
  const eligible = eligibleWinners(snapshot.participants);
  const winnerItems = eligible.map((participant) => ({
    value: participant.id,
    label: participant.label,
  }));
  const winnerValid = eligible.some((participant) => participant.id === winnerId);
  const winnerValue = outcome === 'winner' && winnerValid ? winnerId : undefined;
  const canSave =
    completed && !saving && (outcome !== 'winner' || (winnerValid && winnerId.length > 0));
  const disabledReason = saveDisabledReason({
    completed,
    saving,
    outcome,
    winnerValid,
    eligibleCount: eligible.length,
  });
  const hint = verdictHint(completed, outcome, winnerValid);

  const save = () => {
    if (!canSave) {
      return;
    }
    onSave({
      outcome,
      winnerParticipantId: outcome === 'winner' ? winnerId : null,
      notes,
    });
  };

  return (
    <section
      className={embedded ? 'flex flex-col gap-2' : 'shrink-0 border-t bg-card/50 px-3 py-2.5'}
      data-testid="eval-verdict-columnl"
    >
      <div
        className={
          embedded ? 'flex w-full flex-col gap-2' : 'mx-auto flex w-full max-w-6xl flex-col gap-2'
        }
      >
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 className="font-medium text-sm">Verdict</h2>
          <p className="text-muted-foreground text-xs">{hint}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex w-40 shrink-0 flex-col gap-1">
            <FieldLabel htmlFor={outcomeId}>Outcome</FieldLabel>
            <Select
              items={OUTCOME_OPTIONS}
              value={outcome}
              onValueChange={(next) => {
                const parsed = parseOutcome(next);
                if (parsed) {
                  setOutcome(parsed);
                }
              }}
            >
              <SelectTrigger
                id={outcomeId}
                className="h-8 w-full"
                aria-label="Verdict outcome"
                data-testid="eval-verdict-outcome"
              >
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
          <div className="flex w-48 shrink-0 flex-col gap-1">
            <FieldLabel htmlFor={winnerIdField}>Winner</FieldLabel>
            <Select
              items={winnerItems}
              value={winnerValue}
              disabled={outcome !== 'winner' || eligible.length === 0}
              onValueChange={(next) => {
                if (typeof next === 'string') {
                  setWinnerId(next);
                }
              }}
            >
              <SelectTrigger
                id={winnerIdField}
                className="h-8 w-full"
                aria-label="Verdict winner"
                data-testid="eval-verdict-winner"
              >
                <SelectValue placeholder={winnerPlaceholder(outcome, eligible.length)} />
              </SelectTrigger>
              <SelectContent align="start">
                {winnerItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
              <FieldLabel htmlFor={notesId}>Notes</FieldLabel>
              <span className="text-[11px] text-muted-foreground leading-4">
                {notes.length}/{EVAL_MAX_NOTES_CHARS}
              </span>
            </div>
            <Textarea
              id={notesId}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Observations, tradeoffs, follow-ups"
              rows={1}
              className="h-8 max-h-20 min-h-8 resize-none overflow-y-auto py-1 leading-5"
              maxLength={EVAL_MAX_NOTES_CHARS}
            />
          </div>
          <Button
            type="button"
            size="sm"
            className="h-8 shrink-0 px-3"
            disabled={!canSave}
            title={disabledReason ?? 'Save verdict'}
            aria-label={saving ? 'Saving verdict' : 'Save verdict'}
            onClick={save}
          >
            {saving ? 'Saving…' : 'Save verdict'}
          </Button>
        </div>
      </div>
    </section>
  );
}
