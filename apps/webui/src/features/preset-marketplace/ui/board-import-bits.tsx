import type { ReactNode } from 'react';

export function ImportSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-muted/15 p-2.5">
      <div>
        <h4 className="font-medium text-xs">{title}</h4>
        <p className="text-[10px] text-muted-foreground leading-snug">{hint}</p>
      </div>
      <div className="flex flex-col gap-1.5">{children}</div>
    </section>
  );
}

export function ImportRow({ source, control }: { source: ReactNode; control: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-center gap-2">
      <div className="min-w-0">{source}</div>
      <div className="min-w-0">{control}</div>
    </div>
  );
}

export function SourceRef({
  label,
  detail,
  missing,
}: {
  label: string;
  detail: string;
  missing?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p
        className={
          missing === true
            ? 'truncate text-amber-600 text-xs dark:text-amber-400'
            : 'truncate text-xs'
        }
      >
        {label}
        {missing === true ? ' (missing in export)' : ''}
      </p>
      <p className="truncate text-[10px] text-muted-foreground">{detail}</p>
    </div>
  );
}
