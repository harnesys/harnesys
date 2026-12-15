import { cn } from '@/shared/lib/utils';
import type { ShellCommandView } from '../model/shell-command';

const VERDICT_TONE = {
  allow: 'text-emerald-600 dark:text-emerald-400',
  ask: 'text-amber-600 dark:text-amber-400',
  deny: 'text-destructive',
} as const;

export function ShellCommandBlock({
  view,
  className,
}: {
  view: ShellCommandView;
  className?: string;
}) {
  if (!view.command && view.segments.length === 0) {
    return (
      <p className={cn('text-[11px] text-muted-foreground', className)}>No command captured.</p>
    );
  }
  const blockClassName = cn(
    'max-h-36 overflow-auto rounded-md bg-muted/50 px-2.5 py-2 font-mono text-[12px] leading-relaxed',
    className,
  );
  if (!view.command || view.segments.length === 0) {
    return <pre className={cn(blockClassName, 'whitespace-pre-wrap')}>{view.command}</pre>;
  }
  return (
    <div className={blockClassName}>
      {view.segments.map((segment, index) => (
        <div
          key={index}
          className={cn(segment.verdict ? VERDICT_TONE[segment.verdict] : undefined)}
        >
          {segment.text}
        </div>
      ))}
    </div>
  );
}
