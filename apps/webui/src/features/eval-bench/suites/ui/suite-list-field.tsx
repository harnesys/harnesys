import { XIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Input } from '@/shared/ui/input';
import { parseListField } from '../../model/list-field';

export function SuiteListField({
  id,
  value,
  onChange,
  placeholder,
  suggestions = [],
  maxItems,
  ariaLabel,
  disabled = false,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  suggestions?: readonly string[];
  maxItems?: number;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pending, setPending] = useState('');
  const items = parseListField(value);
  const atLimit = maxItems !== undefined && items.length >= maxItems;
  const suggestionItems = suggestions.filter((item) => !items.includes(item));
  let inputPlaceholder: string | undefined;
  if (atLimit) {
    inputPlaceholder = 'Limit reached';
  } else if (items.length === 0) {
    inputPlaceholder = placeholder;
  }

  const appendItems = (current: readonly string[], additions: readonly string[]): string[] => {
    const next = [...current];
    for (const item of additions) {
      if (item.length === 0 || next.includes(item)) {
        continue;
      }
      if (maxItems !== undefined && next.length >= maxItems) {
        break;
      }
      next.push(item);
    }
    return next;
  };

  const emit = (next: string[]) => {
    if (next.length !== items.length || next.some((item, index) => item !== items[index])) {
      onChange(next.join(', '));
    }
  };

  const commit = (raw: string) => {
    const next = appendItems(items, parseListField(raw));
    setPending('');
    emit(next);
  };

  const remove = (item: string) => {
    const merged = appendItems(items, parseListField(pending));
    setPending('');
    emit(merged.filter((entry) => entry !== item));
  };

  const addSuggestion = (item: string) => {
    const next = appendItems(items, [...parseListField(pending), item]);
    setPending('');
    emit(next);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div
        ref={containerRef}
        className="flex min-h-7 w-full flex-wrap items-center gap-1 rounded-lg border border-input bg-transparent px-1.5 py-1 text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30"
      >
        {items.map((item, index) => (
          <span
            key={`${item}-${index}`}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs"
          >
            <span className="truncate">{item}</span>
            <button
              type="button"
              className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
              aria-label={`Remove ${item}`}
              disabled={disabled}
              onClick={() => remove(item)}
            >
              <XIcon className="size-3" />
            </button>
          </span>
        ))}
        <Input
          id={inputId}
          value={pending}
          aria-label={ariaLabel}
          disabled={disabled || atLimit}
          placeholder={inputPlaceholder}
          className="h-5 min-w-28 flex-1 border-0 bg-transparent px-1 py-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
          onChange={(event) => {
            const next = event.target.value;
            if (next.includes(',') || next.includes('\n')) {
              commit(next);
            } else {
              setPending(next);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              commit(pending);
            } else if (event.key === 'Backspace' && pending.length === 0) {
              const last = items[items.length - 1];
              if (last !== undefined) {
                remove(last);
              }
            }
          }}
          onBlur={(event) => {
            const nextFocus = event.relatedTarget;
            if (nextFocus instanceof Node && containerRef.current?.contains(nextFocus)) {
              return;
            }
            commit(pending);
          }}
        />
      </div>
      {suggestions.length > 0 && suggestionItems.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-muted-foreground text-xs">Suggestions:</span>
          {suggestionItems.slice(0, 8).map((item) => (
            <button
              key={item}
              type="button"
              disabled={disabled || atLimit}
              className="rounded-md border border-border px-1.5 py-0.5 text-muted-foreground text-xs outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
              onClick={() => addSuggestion(item)}
            >
              + {item}
            </button>
          ))}
        </div>
      ) : null}
      {maxItems !== undefined && maxItems - items.length <= 3 && !atLimit ? (
        <span className="text-muted-foreground text-xs">
          {items.length}/{maxItems} items
        </span>
      ) : null}
    </div>
  );
}
