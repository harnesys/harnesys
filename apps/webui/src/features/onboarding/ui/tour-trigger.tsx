import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { TOUR_TRIGGER_ICON } from '../model/tour-steps';
import { useProductTourStore } from '../model/tour-store';

export function ProductTourTrigger({ className, label }: { className?: string; label?: string }) {
  const orgId = useOrgId();
  const start = useProductTourStore((state) => state.start);
  if (!orgId) {
    return null;
  }
  const Icon = TOUR_TRIGGER_ICON;
  const title = label ?? 'Product tour';
  return (
    <Button
      type="button"
      variant="ghost"
      size={label ? 'sm' : 'icon-sm'}
      title={title}
      aria-label={title}
      data-testid="product-tour-trigger"
      className={cn('text-muted-foreground', className)}
      onClick={() => start(orgId)}
    >
      <Icon />
      {label ? <span>{label}</span> : null}
    </Button>
  );
}
