import { EVAL_MAX_CASE_TURNS, EVAL_MAX_PROMPT_CHARS } from '@harnesys/contracts';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useId } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';
import { newEditableTurn } from '../model/suite-draft-factories';
import type { EditableTurn } from '../model/suite-draft-types';

export function SuiteTurnsEditor({
  turns,
  onChange,
}: {
  turns: EditableTurn[];
  onChange: (next: EditableTurn[]) => void;
}) {
  const baseId = useId();
  const totalChars = turns.reduce((sum, turn) => sum + turn.text.length, 0);
  const setTurnText = (key: string, text: string) => {
    onChange(turns.map((turn) => (turn.key === key ? { ...turn, text } : turn)));
  };
  const moveTurn = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    const item = turns[index];
    const swap = turns[target];
    if (!item || !swap) {
      return;
    }
    const next = [...turns];
    next[index] = swap;
    next[target] = item;
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-2" data-testid="suite-turns-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">
          Each turn is sent in order as a user message. Total {totalChars}/{EVAL_MAX_PROMPT_CHARS}{' '}
          characters.
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={turns.length >= EVAL_MAX_CASE_TURNS}
          onClick={() => onChange([...turns, newEditableTurn()])}
        >
          <PlusIcon />
          Add turn ({turns.length}/{EVAL_MAX_CASE_TURNS})
        </Button>
      </div>
      {turns.length === 0 ? (
        <p className="rounded-lg border border-dashed p-3 text-muted-foreground text-xs">
          No turns yet. Add at least one user message.
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        {turns.map((turn, index) => (
          <div
            key={turn.key}
            className="flex flex-col gap-1.5 rounded-lg border bg-card/50 p-2"
            data-testid={`suite-turn-${index}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <span className="font-medium text-muted-foreground text-xs tabular-nums">
                  Turn {index + 1}
                </span>
                <Badge variant="outline" className="text-muted-foreground">
                  user
                </Badge>
              </span>
              <div className="flex items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title="Move turn up"
                  aria-label={`Move turn ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => moveTurn(index, -1)}
                >
                  <ArrowUpIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title="Move turn down"
                  aria-label={`Move turn ${index + 1} down`}
                  disabled={index === turns.length - 1}
                  onClick={() => moveTurn(index, 1)}
                >
                  <ArrowDownIcon />
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="icon-xs"
                  title={turns.length <= 1 ? 'At least one turn is required' : 'Remove turn'}
                  aria-label={`Remove turn ${index + 1}`}
                  disabled={turns.length <= 1}
                  onClick={() => onChange(turns.filter((item) => item.key !== turn.key))}
                >
                  <Trash2Icon />
                </Button>
              </div>
            </div>
            <label htmlFor={`${baseId}-turn-${turn.key}`} className="sr-only">
              Turn {index + 1} text
            </label>
            <Textarea
              id={`${baseId}-turn-${turn.key}`}
              value={turn.text}
              onChange={(event) => setTurnText(turn.key, event.target.value)}
              className="max-h-56 min-h-20"
              maxLength={EVAL_MAX_PROMPT_CHARS}
              placeholder="User message sent in this turn"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
