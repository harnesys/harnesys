import { FolderIcon, FolderInputIcon, FolderSearchIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

export function SubfolderInput({
  value,
  invalid,
  disabled,
  ariaLabel,
  placeholder = 'subfolder (optional)',
  onChange,
  onBlur,
  suggestion,
  onSuggest,
  onBrowse,
  browseDisabled = false,
}: {
  value: string;
  invalid: boolean;
  disabled: boolean;
  ariaLabel: string;
  placeholder?: string;
  onChange: (next: string) => void;
  onBlur: () => void;
  suggestion?: string | null;
  onSuggest?: () => void;
  onBrowse: () => void;
  browseDisabled?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex h-7 min-w-0 flex-1 items-center gap-1 rounded-lg border border-input bg-transparent pr-1 pl-2.5 text-sm outline-none transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-disabled:pointer-events-none has-disabled:opacity-50 dark:bg-input/30',
        invalid && 'border-destructive ring-3 ring-destructive/20',
      )}
    >
      <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        className="h-6 min-w-0 flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-muted-foreground"
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onBlur();
          }
        }}
      />
      {suggestion && onSuggest ? (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="shrink-0 text-muted-foreground"
          title={`Use issue folder (${suggestion})`}
          aria-label={`Use issue folder (${suggestion})`}
          disabled={disabled}
          data-testid="issue-subfolder-suggest"
          onClick={onSuggest}
        >
          <FolderInputIcon className="size-3.5" />
        </Button>
      ) : null}
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="shrink-0 text-muted-foreground"
        title="Browse source folders"
        aria-label="Browse source folders"
        disabled={disabled || browseDisabled}
        data-testid="workspace-subfolder-browse"
        onClick={onBrowse}
      >
        <FolderSearchIcon className="size-3.5" />
      </Button>
    </div>
  );
}
