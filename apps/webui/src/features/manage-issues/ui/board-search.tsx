import { MAX_ISSUE_SEARCH_QUERY_CHARS } from '@harnesys/contracts';
import { SearchIcon, XIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';

export function BoardSearchInput({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn('relative min-w-0', className)}>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="text"
        aria-label="Search issues"
        placeholder="Search issues"
        maxLength={MAX_ISSUE_SEARCH_QUERY_CHARS}
        data-testid="board-search-input"
        className="h-7 pr-7 pl-7 text-xs"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          onChange('');
        }}
      />
      {value.length > 0 ? (
        <button
          type="button"
          aria-label="Clear issue search"
          data-testid="board-search-clear"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => {
            onChange('');
          }}
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
