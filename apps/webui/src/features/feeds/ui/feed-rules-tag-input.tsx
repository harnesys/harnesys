import { PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export function TagTokenInput({
  values,
  onAdd,
  onRemove,
  testIdPrefix,
}: {
  values: string[];
  onAdd: (value: string) => void;
  onRemove: (value: string) => void;
  testIdPrefix: string;
}) {
  const [draft, setDraft] = useState('');
  const commit = (): void => {
    const parts = draft
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    for (const part of parts) {
      if (!values.includes(part)) {
        onAdd(part);
      }
    }
    setDraft('');
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {values.map((value) => (
          <span
            key={value}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pr-1 pl-2 text-xs"
          >
            {value}
            <button
              type="button"
              aria-label={`Remove ${value}`}
              className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => onRemove(value)}
            >
              <XIcon className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <div className="flex min-w-40 flex-1 items-center gap-1">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                commit();
              } else if (event.key === 'Backspace' && draft.length === 0 && values.length > 0) {
                const last = values[values.length - 1];
                if (last !== undefined) {
                  onRemove(last);
                }
              }
            }}
            onBlur={commit}
            placeholder="Add tag and press Enter"
            aria-label="Add tag"
            className="h-7 text-xs"
            data-testid={`${testIdPrefix}-input`}
          />
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Add tag"
            onClick={commit}
          >
            <PlusIcon className="size-3.5" />
          </Button>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Separate tags with a comma or Enter. Tags are freeform and match exactly.
      </p>
    </div>
  );
}
