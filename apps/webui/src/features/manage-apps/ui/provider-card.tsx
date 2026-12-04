import type { ProviderCatalogEntry } from '@harnesys/contracts';
import { AppWindowIcon, ChevronRightIcon, UsersIcon } from 'lucide-react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { buttonVariants } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { EntityCard } from '@/shared/ui/entity-card';
import { StatusDot } from '@/shared/ui/status-dot';
import { ProviderMark } from './provider-mark.tsx';
import { isConnected, type ProviderCounts, type ProviderView } from './provider-views.ts';

function plural(count: number, word: string): string {
  return count === 1 ? `1 ${word}` : `${count} ${word}s`;
}

function kindSummary(provider: ProviderCatalogEntry): string {
  const prefix = `${provider.label} `;
  const labels = [...provider.appKinds, ...provider.accountKinds].map((kind) =>
    kind.label.startsWith(prefix) ? kind.label.slice(prefix.length) : kind.label,
  );
  return [...new Set(labels)].join(' · ');
}

function connectionSummary(counts: ProviderCounts): string {
  if (counts.lastVerifiedAt !== null) {
    return `Last verified ${relativeTimeText(counts.lastVerifiedAt)}`;
  }
  if (!isConnected(counts)) {
    return 'No connections yet';
  }
  return 'Connected · not verified yet';
}

function ConnectionStatus({ connected }: { connected: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
      <StatusDot tone={connected ? 'ok' : 'off'} />
      {connected ? 'Connected' : 'Not connected'}
    </span>
  );
}

export function ProviderCard({ orgId, view }: { orgId: string; view: ProviderView }) {
  const { provider, counts } = view;
  const path = studioPath.app(orgId, provider.id);
  return (
    <EntityCard
      testId={`apps-tile-${provider.id}`}
      icon={
        <ProviderMark
          label={provider.label}
          iconSvg={provider.iconSvg}
          iconColor={provider.iconColor}
          size="md"
        />
      }
      title={
        <Link to={path} className="hover:underline" data-testid={`apps-open-${provider.id}`}>
          {provider.label}
        </Link>
      }
      subtitle={kindSummary(provider)}
      status={<ConnectionStatus connected={isConnected(counts)} />}
      description={provider.description}
      meta={
        <>
          <span className="inline-flex items-center gap-1">
            <AppWindowIcon aria-hidden="true" />
            {plural(counts.apps, 'app')}
          </span>
          <span className="inline-flex items-center gap-1">
            <UsersIcon aria-hidden="true" />
            {plural(counts.accounts, 'account')}
          </span>
          {counts.problems.map((problem) => (
            <RowChip key={problem} tone="danger">
              {problem}
            </RowChip>
          ))}
        </>
      }
      footerStart={connectionSummary(counts)}
      action={
        <Link
          to={path}
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'sm' }),
            'shrink-0 text-muted-foreground',
          )}
          data-testid={`apps-details-${provider.id}`}
        >
          Manage
          <ChevronRightIcon data-icon="inline-end" />
        </Link>
      }
    />
  );
}
