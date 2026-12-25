import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/shared/lib/utils';

const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg font-medium text-sm outline-none transition-all hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-muted aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[state=on]:bg-muted dark:aria-invalid:ring-destructive/40 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        outline: 'border border-input bg-transparent hover:bg-muted',
        segment: cn(
          'rounded-md border-0 bg-transparent font-medium',
          'text-muted-foreground shadow-none',
          'hover:bg-transparent hover:text-foreground',
          'aria-pressed:bg-foreground/[0.05] aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-[inset_0_1px_0_rgba(255,255,255,0.02),0_2px_8px_-4px_rgba(0,0,0,0.25)]',
          'data-[state=on]:bg-foreground/[0.05] data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:shadow-[inset_0_1px_0_rgba(255,255,255,0.02),0_2px_8px_-4px_rgba(0,0,0,0.25)]',
          'dark:hover:text-foreground',
        ),
      },
      size: {
        default:
          'h-7 min-w-7 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        md: 'h-7 min-w-7 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
        lg: 'h-9 min-w-9 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
      },
    },
    compoundVariants: [
      {
        variant: 'segment',
        size: 'default',
        class: 'h-full min-w-16 rounded-md px-2.5 text-sm',
      },
      {
        variant: 'segment',
        size: 'md',
        class: 'h-full min-w-16 rounded-md px-2.5 text-sm',
      },
      {
        variant: 'segment',
        size: 'sm',
        class: 'h-full min-w-12 rounded-md px-2 text-[0.8rem]',
      },
    ],
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);
function Toggle({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Toggle, toggleVariants };
