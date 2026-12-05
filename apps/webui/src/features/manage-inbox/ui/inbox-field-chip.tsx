import { cn } from '@/shared/lib/utils';

interface InboxFieldChipProps {
  label: string;
  value: string;
  href?: string;
  className?: string;
  labelClassName?: string;
}

export function InboxFieldChip({
  label,
  value,
  href,
  className,
  labelClassName,
}: InboxFieldChipProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 max-w-full items-baseline gap-1.5 rounded-md bg-background/80 px-2 py-1 text-xs',
        className,
      )}
    >
      <span
        className={cn('shrink-0 text-muted-foreground uppercase tracking-wide', labelClassName)}
      >
        {label}
      </span>
      {href ? (
        <a
          href={href}
          className="min-w-0 truncate text-foreground/75 underline-offset-2 hover:underline"
        >
          {value}
        </a>
      ) : (
        <span className="min-w-0 truncate text-foreground/75">{value}</span>
      )}
    </div>
  );
}
