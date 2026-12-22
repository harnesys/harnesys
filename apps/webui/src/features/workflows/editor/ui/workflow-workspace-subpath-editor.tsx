import { FolderSearchIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export function SubpathEditor({
  value,
  invalid,
  canBrowse,
  onChange,
  onApply,
  onBrowse,
}: {
  value: string;
  invalid: boolean;
  canBrowse: boolean;
  onChange: (value: string) => void;
  onApply: () => void;
  onBrowse: () => void;
}) {
  return (
    <div className="mt-1 flex flex-col gap-1 border-t pt-2">
      <div className="flex items-center gap-1.5">
        <Input
          className="h-7 min-w-0 flex-1 font-mono text-xs"
          placeholder="subfolder (optional)"
          aria-label="Workspace subfolder"
          aria-invalid={invalid || undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onApply();
            }
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={invalid} onClick={onApply}>
          Apply
        </Button>
        {canBrowse ? (
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            title="Browse folders"
            aria-label="Browse folders"
            onClick={onBrowse}
          >
            <FolderSearchIcon className="size-3.5" />
          </Button>
        ) : null}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {invalid
          ? 'Subfolder must stay inside the workspace root'
          : 'Relative to the workspace root. Leave empty for the root.'}
      </p>
    </div>
  );
}
