import { cn } from '@/shared/lib/utils';
import { EntityMark } from '@/shared/ui/entity-tile';

const MARK_ICON = { sm: 'size-4.5', md: 'size-5', lg: 'size-7' } as const;

export function ProviderMark({
  label,
  iconSvg,
  iconColor,
  size = 'md',
  className,
}: {
  label: string;
  iconSvg: string | null;
  iconColor: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <EntityMark
      size={size}
      color={iconColor ?? undefined}
      className={cn(
        iconColor === null && 'border-transparent bg-muted/50 text-muted-foreground',
        className,
      )}
      icon={
        iconSvg ? (
          <img
            alt=""
            className={MARK_ICON[size]}
            src={`data:image/svg+xml,${encodeURIComponent(iconSvg)}`}
          />
        ) : (
          <span className={cn('font-heading font-medium', MARK_ICON[size])}>
            {label.slice(0, 1).toUpperCase()}
          </span>
        )
      }
    />
  );
}
