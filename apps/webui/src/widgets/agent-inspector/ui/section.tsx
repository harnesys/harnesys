import type { ReactNode } from 'react';

export function Section({
  label,
  hint,
  action,
  children,
}: {
  label: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-7 flex flex-col gap-2 first:mt-0">
      <div className="flex h-6 items-center gap-2 px-1.5">
        <h2 className="truncate font-medium text-[11px] text-muted-foreground">{label}</h2>
        {hint ? (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70 tabular-nums">
            {hint}
          </span>
        ) : null}
        {action ? <div className="ml-auto flex shrink-0 items-center gap-0.5">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function SectionEmpty({ children }: { children: ReactNode }) {
  return <p className="px-1.5 text-[11px] text-muted-foreground leading-snug">{children}</p>;
}
