import { EVAL_MAX_COMMAND_ARGS, EVAL_MAX_COMMAND_TIMEOUT_MS } from '@harnesys/contracts';
import { AlertTriangleIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import type { EditableCriterion } from '../model/suite-draft-types';

function FieldLabel({ children }: { children: string }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {children}
    </span>
  );
}

function CriterionArgvEditor({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const setArg = (index: number, value: string) => {
    const argv = criterion.argv.map((item, itemIndex) => (itemIndex === index ? value : item));
    onPatch({ argv });
  };
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel>Command arguments</FieldLabel>
      <span className="text-muted-foreground text-xs">
        First row is the executable, following rows are its arguments. Runs without a shell; exit
        code 0 passes.
      </span>
      {criterion.argv.map((arg, index) => (
        <div key={`${criterion.key}-argv-${index}`} className="flex items-center gap-1.5">
          <span className="w-6 shrink-0 text-muted-foreground text-xs tabular-nums">
            {index + 1}
          </span>
          <Input
            value={arg}
            onChange={(event) => setArg(index, event.target.value)}
            aria-label={`Argv argument ${index + 1}`}
            placeholder={index === 0 ? 'executable' : 'argument'}
            className="font-mono text-xs"
          />
          <Button
            type="button"
            variant="destructive"
            size="icon-sm"
            title="Remove argument"
            aria-label="Remove argument"
            disabled={criterion.argv.length <= 1}
            onClick={() =>
              onPatch({ argv: criterion.argv.filter((_, itemIndex) => itemIndex !== index) })
            }
          >
            <Trash2Icon />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={criterion.argv.length >= EVAL_MAX_COMMAND_ARGS}
        onClick={() => onPatch({ argv: [...criterion.argv, ''] })}
      >
        <PlusIcon />
        Add argument ({criterion.argv.length}/{EVAL_MAX_COMMAND_ARGS})
      </Button>
    </div>
  );
}

export function CommandCriterionFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const baseId = useId();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2 rounded-lg border border-status-warn/30 bg-status-warn/10 p-2.5 text-status-warn text-xs">
        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
        <span>
          Runs the command directly (no shell) in a fresh copy of the case workspace with scrubbed
          environment variables. Only add commands you trust. Maximum timeout{' '}
          {EVAL_MAX_COMMAND_TIMEOUT_MS} ms.
        </span>
      </div>
      <CriterionArgvEditor criterion={criterion} onPatch={onPatch} />
      <div className="grid gap-3 md:grid-cols-2">
        <label htmlFor={`${baseId}-timeout`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Timeout (ms)</FieldLabel>
          <Input
            id={`${baseId}-timeout`}
            type="number"
            min={1}
            max={EVAL_MAX_COMMAND_TIMEOUT_MS}
            value={criterion.timeoutMs}
            onChange={(event) => onPatch({ timeoutMs: event.target.value })}
            placeholder="60000"
          />
          <span className="text-muted-foreground text-xs">
            Required. Maximum 120000 ms (2 min).
          </span>
        </label>
        <label htmlFor={`${baseId}-cwd`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Working directory</FieldLabel>
          <Input
            id={`${baseId}-cwd`}
            value={criterion.cwd}
            onChange={(event) => onPatch({ cwd: event.target.value })}
            className="font-mono text-xs"
            placeholder="workspace root"
          />
          <span className="text-muted-foreground text-xs">
            Optional path relative to the workspace root.
          </span>
        </label>
      </div>
    </div>
  );
}
