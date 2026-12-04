import type { VaultEntryKind } from '@harnesys/contracts';
import { BracesIcon, KeyRoundIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { EntityMark } from '@/shared/ui/entity-tile';

const MARK_ICON = { sm: '[&_svg]:size-4', md: '[&_svg]:size-5', lg: '[&_svg]:size-6' } as const;
const VAULT_KIND_STYLE: Record<VaultEntryKind, { color: string; icon: ReactNode }> = {
  secret: { color: '#F59E0B', icon: <KeyRoundIcon /> },
  variable: { color: '#94A3B8', icon: <BracesIcon /> },
};

export function VaultMark({
  kind,
  size = 'md',
  className,
}: {
  kind: VaultEntryKind;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const style = VAULT_KIND_STYLE[kind];
  return (
    <EntityMark
      size={size}
      color={style.color}
      className={cn(MARK_ICON[size], className)}
      icon={style.icon}
    />
  );
}
