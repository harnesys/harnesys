import { ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/shared/lib/utils';
import { buttonVariants } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { EntityCard } from '@/shared/ui/entity-card';
import { StatusDot } from '@/shared/ui/status-dot';
import { Switch } from '@/shared/ui/switch';
import { AddonMark } from './addon-mark';
import type { AddonCardModel } from './lib/addon-cards';
import { ADDON_TRUST_LABEL, addonHealthLabel, addonHealthTone } from './lib/addon-labels';

interface AddonTileProps {
  card: AddonCardModel;
  pending: boolean;
  path: string;
  onEnable: () => void;
  onDisable: () => void;
}

export function AddonTile({ card, pending, path, onEnable, onDisable }: AddonTileProps) {
  const latest = card.versions[0];
  const org = card.org;
  const enabled = org?.enabled === true;
  return (
    <EntityCard
      testId={`manage-addon-${card.id}`}
      icon={<AddonMark size="sm" icon={org?.icon} color={org?.color} />}
      title={
        <Link to={path} data-testid={`addon-open-${card.id}`} className="hover:underline">
          {card.title}
        </Link>
      }
      subtitle={card.id}
      status={
        org && enabled ? (
          <span data-testid={`addon-state-${card.id}`}>
            <StatusDot tone={addonHealthTone(org.health)} label={addonHealthLabel(org.health)} />
          </span>
        ) : undefined
      }
      description={card.description || card.id}
      meta={
        <>
          <span className="font-mono">{org?.version ?? latest?.version ?? card.id}</span>
          {latest?.trust === 'builtin' ? <RowChip>System</RowChip> : null}
          {latest && latest.trust !== 'builtin' ? (
            <RowChip>{ADDON_TRUST_LABEL[latest.trust]}</RowChip>
          ) : null}
          {card.versions.length > 1 ? (
            <RowChip>{`${card.versions.length} versions`}</RowChip>
          ) : null}
          {org && org.compatibility.outcome === 'incompatible' ? (
            <RowChip tone="danger">incompatible</RowChip>
          ) : null}
          {org?.updateAvailable ? (
            <RowChip tone="warn">update {org.updateAvailable}</RowChip>
          ) : null}
        </>
      }
      footerStart={
        org ? (
          <span className="inline-flex items-center gap-2">
            <Switch
              size="sm"
              checked={enabled}
              disabled={pending}
              onCheckedChange={(value) => (value === true ? onEnable() : onDisable())}
              data-testid={`addon-switch-${card.id}`}
              aria-label={enabled ? `Disable ${card.title}` : `Enable ${card.title}`}
            />
            {enabled ? 'Enabled' : 'Disabled'}
          </span>
        ) : (
          'Not enabled'
        )
      }
      action={
        <Link
          to={path}
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'sm' }),
            'shrink-0 text-muted-foreground',
          )}
          data-testid={`addon-details-${card.id}`}
        >
          Details
          <ChevronRightIcon data-icon="inline-end" />
        </Link>
      }
    />
  );
}
