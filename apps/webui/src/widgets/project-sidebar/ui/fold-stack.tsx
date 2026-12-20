import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

const FOLD_BORDER =
  '0 0 0 1.5px color-mix(in oklab, color-mix(in oklab, currentColor, black 80%) 80%, transparent)';

/**
 * Telegram-style fanned leading icon for grouped/folded sidebar rows,
 * so a fold is visually distinct from a single thread with the same avatar.
 * A single back card fans out behind the front card, both opaque
 * (tint composited over the sidebar color), and separated by a solid
 * outline in the leading icon's own color.
 */
export function FoldStack({
  children,
  className,
  toneClassName,
  toneStyle,
}: {
  children: ReactNode;
  className?: string;
  toneClassName?: string;
  toneStyle?: CSSProperties;
}) {
  return (
    <span
      className={cn(
        'relative inline-flex size-7 shrink-0 items-center justify-center',
        toneClassName,
        'bg-transparent',
        className,
      )}
      style={toneStyle?.color ? { color: toneStyle.color } : undefined}
      data-fold-stack="true"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 origin-bottom -rotate-[16deg] rounded-lg bg-sidebar"
        style={{ boxShadow: FOLD_BORDER }}
      >
        <span className={cn('absolute inset-0 rounded-lg', toneClassName)} style={toneStyle} />
      </span>
      <span
        className="relative z-[1] inline-flex shrink-0 rounded-lg bg-sidebar"
        style={{ boxShadow: FOLD_BORDER }}
      >
        {children}
      </span>
    </span>
  );
}
