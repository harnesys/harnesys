import { HashIcon, type LucideIcon, type LucideProps, PuzzleIcon } from 'lucide-react';
import { DynamicIcon, dynamicIconImports, type IconName, iconNames } from 'lucide-react/dynamic';
import { type ComponentType, forwardRef } from 'react';
import { cn } from '@/shared/lib/utils';

export type IconComponent = ComponentType<{ className?: string }>;

export const LUCIDE_ICON_NAMES: readonly string[] = iconNames;

export function isLucideIconName(name: string): name is IconName {
  return Object.hasOwn(dynamicIconImports, name);
}

const dynamicIconCache = new Map<IconName, LucideIcon>();

function dynamicIcon(name: IconName): LucideIcon {
  return forwardRef<SVGSVGElement, LucideProps>((props, ref) => (
    <DynamicIcon {...props} name={name} ref={ref} />
  ));
}

export function lucideIcon(name: string, Fallback: LucideIcon): IconComponent {
  if (!isLucideIconName(name)) {
    return Fallback;
  }
  let cached = dynamicIconCache.get(name);
  if (cached === undefined) {
    cached = dynamicIcon(name);
    dynamicIconCache.set(name, cached);
  }
  return cached;
}

/**
 * Renders an icon reference coming from the API: either a lucide icon name
 * (kebab-case, resolved lazily per icon) or an inline SVG as a `data:image/`
 * URI (addon-shipped icon).
 */
export function IconRef({ icon, className }: { icon: string; className?: string }) {
  if (icon.startsWith('data:image/')) {
    return (
      <img
        src={icon}
        className={cn('object-contain', className)}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
    );
  }
  const Icon = lucideIcon(icon, PuzzleIcon);
  return <Icon className={className} />;
}

export function ChannelIcon({
  icon,
  color,
  className,
}: {
  icon?: string | null;
  color?: string | null;
  className?: string;
}) {
  if (icon) {
    return (
      <span
        className="inline-flex items-center justify-center"
        style={color ? { color } : undefined}
      >
        <IconRef icon={icon} className={className} />
      </span>
    );
  }
  return (
    <HashIcon
      className={cn(className, color ? undefined : 'text-emerald-500/90')}
      style={color ? { color } : undefined}
      aria-hidden
    />
  );
}
