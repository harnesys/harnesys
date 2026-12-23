import { cn } from '@/shared/lib/utils';
import { Checkbox } from '@/shared/ui/checkbox';

export interface ToolPackageGroup {
  key: string;
  label: string;
  tools: string[];
  outside?: boolean;
}

export function ToolPackageGrid({
  groups,
  selected,
  ariaPrefix = 'Mode tools',
  outsideLabel,
  disabled = false,
  onToggle,
}: {
  groups: ToolPackageGroup[];
  selected: string[];
  ariaPrefix?: string;
  outsideLabel: string;
  disabled?: boolean;
  onToggle: (name: string) => void;
}) {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2"
      data-testid="tool-package-groups"
    >
      {groups.map((group) => (
        <section
          key={group.key}
          className={cn(
            'flex min-w-0 flex-col gap-1 rounded-md border p-2',
            group.outside ? 'border-destructive/40' : 'border-border/60',
          )}
          data-testid={`tool-package-group-${group.key}`}
        >
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 truncate font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              {group.label}
            </p>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              {group.tools.length}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            {group.tools.map((name) => (
              <div key={name} className="flex items-center gap-2 py-0.5">
                <Checkbox
                  checked={selected.includes(name)}
                  disabled={disabled}
                  onCheckedChange={() => onToggle(name)}
                  aria-label={`${ariaPrefix}: ${name}`}
                />
                <span className="min-w-0 truncate text-sm">{name}</span>
                {group.outside ? (
                  <span className="shrink-0 rounded border border-border/60 px-1 text-[10px] text-muted-foreground">
                    {outsideLabel}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
