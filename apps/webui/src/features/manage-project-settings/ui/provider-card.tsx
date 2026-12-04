import type { ProviderPublic } from '@harnesys/studio-shared';
import { GlobeIcon, KeyRoundIcon } from 'lucide-react';
import { initialsFromLabel } from '@/features/manage-agent';
import { EntityCard, EntityCardAction, EntityIconTile } from '@/shared/ui/entity-card';
import { StatusDot } from '@/shared/ui/status-dot';
import { DriverLogo, hasDriverLogo } from './driver-logos';
import {
  providerDriverLabel,
  providerEndpointLabel,
  providerKeyLabel,
  providerModelsAttached,
} from './provider-display';

function ProviderStatus({ enabled }: { enabled: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
      <StatusDot tone={enabled ? 'ok' : 'off'} />
      {enabled ? 'Enabled' : 'Disabled'}
    </span>
  );
}

export function ProviderCard({
  provider,
  defaultUrl,
  onOpen,
}: {
  provider: ProviderPublic;
  defaultUrl?: string;
  onOpen: () => void;
}) {
  return (
    <EntityCard
      testId={`provider-${provider.name}`}
      icon={
        <EntityIconTile
          tone={provider.enabled ? 'accent' : 'neutral'}
          className="font-medium font-mono text-[10px]"
        >
          {hasDriverLogo(provider.driver) ? (
            <DriverLogo driver={provider.driver} />
          ) : (
            initialsFromLabel(provider.name)
          )}
        </EntityIconTile>
      }
      title={provider.name}
      subtitle={providerDriverLabel(provider.driver)}
      status={<ProviderStatus enabled={provider.enabled} />}
      meta={
        <>
          <span className="inline-flex min-w-0 items-center gap-1">
            <KeyRoundIcon />
            <span className="truncate">{providerKeyLabel(provider)}</span>
          </span>
          <span className="inline-flex min-w-0 items-center gap-1">
            <GlobeIcon />
            <span className="truncate">{providerEndpointLabel(provider, defaultUrl)}</span>
          </span>
        </>
      }
      footerStart={providerModelsAttached(provider.models.length)}
      action={<EntityCardAction onClick={onOpen}>Manage</EntityCardAction>}
      onOpen={onOpen}
    />
  );
}
