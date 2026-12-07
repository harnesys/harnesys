import type { AddonTrust, OrgAddonDetail, OrgAddonHealth } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Fragment } from 'react';
import { useNavigate } from 'react-router';
import { addonPackagesQuery } from '@/shared/api/addon-packages';
import { orgAddonDetailQuery } from '@/shared/api/addons';
import { studioPath } from '@/shared/config/routes';
import { Badge } from '@/shared/ui/badge';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { StatusDot } from '@/shared/ui/status-dot';
import { AddonLogPanel } from './addon-log-panel';
import { AddonMark } from './addon-mark';
import { AddonControls, AddonStateHint } from './detail-actions';
import { KnowledgeSourcesSection } from './knowledge-sources-section';
import {
  ADDON_TRUST_LABEL,
  activationLabel,
  addonHealthLabel,
  addonHealthTone,
  runtimeProfileLabel,
} from './lib/addon-labels';
import { invalidateAddonScope } from './lib/addon-scope';
import type { AddonBanner } from './lib/banners';
import { deriveAddonBanners } from './lib/banners';
import {
  applyAddonNotes,
  defaultSectionEntries,
  ensurePermissionsSection,
  isPreviewSection,
  sortSectionEntries,
  viewSectionsFromDetail,
} from './lib/view-sections';
import { renderSection } from './section-registry';
import { DiagnosticsSection } from './sections/diagnostics-section';

export function AddonDetailPane({ orgId, addonId }: { orgId: string; addonId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detail = useQuery(orgAddonDetailQuery(orgId, addonId));
  const packages = useQuery(addonPackagesQuery());
  const backPath = studioPath.settings(orgId, 'addons');
  const goBack = () => void navigate(backPath);

  if (detail.isPending) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="addon-detail-loading">
        Loading add-on...
      </p>
    );
  }
  if (detail.isError) {
    return (
      <SettingsErrorBanner
        message={detail.error instanceof Error ? detail.error.message : String(detail.error)}
        onRetry={() => void detail.refetch()}
        testId="addon-detail-error"
      />
    );
  }

  const value = detail.data;
  const installed = value.installed;
  const installedPackages = packages.data?.items ?? [];
  const trust =
    (
      installedPackages.find((pkg) => pkg.id === addonId && pkg.version === value.version) ??
      installedPackages.find((pkg) => pkg.id === addonId)
    )?.trust ?? null;
  const banners = deriveAddonBanners(value, trust);
  const entries = sortSectionEntries(
    ensurePermissionsSection(
      applyAddonNotes(
        (viewSectionsFromDetail(value) ?? defaultSectionEntries()).filter(
          (entry) => installed || isPreviewSection(entry),
        ),
        value.notes,
      ),
    ),
  );
  const invalidate = () => void invalidateAddonScope(queryClient, orgId);

  return (
    <div className="flex w-full flex-col gap-6" data-testid="addon-detail-page">
      <div className="flex flex-col gap-4" data-testid="addon-detail-hero">
        <div className="flex min-w-0 items-start gap-4">
          <AddonMark size="lg" icon={value.icon} color={value.color} />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <SettingsPageHead
              title={value.title}
              description={value.description}
              actions={<AddonControls orgId={orgId} detail={value} onRemoved={goBack} />}
            />
            <AddonIdentity detail={value} trust={trust} />
          </div>
        </div>
        <AddonFacts detail={value} />
      </div>
      {banners.length > 0 ? (
        <div className="flex flex-col gap-3">
          {banners.map((banner) => (
            <AddonBannerBlock key={banner.id} banner={banner} />
          ))}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col">
        {entries.map((entry, index) => (
          <Fragment
            key={
              entry.kind === 'known'
                ? `${entry.section.type}-${index}`
                : `${entry.sectionType}-${index}`
            }
          >
            {renderSection(entry, {
              orgId,
              addonId,
              detail: value,
              installed,
              onRefresh: invalidate,
            })}
          </Fragment>
        ))}
        {installed ? (
          <KnowledgeSourcesSection orgId={orgId} addonId={addonId} detail={value} />
        ) : null}
        {installed ? <DiagnosticsSection orgId={orgId} addonId={addonId} /> : null}
        {installed ? <AddonLogPanel orgId={orgId} addonId={addonId} /> : null}
      </div>
    </div>
  );
}

function stateLabel(detail: OrgAddonDetail): string {
  if (!detail.installed) {
    return 'Not enabled';
  }
  return detail.enabled ? 'Enabled' : 'Disabled';
}

function MetaItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] text-muted-foreground uppercase tracking-wide">{label}</span>
      <span className="text-[13px]">{value}</span>
    </div>
  );
}

function AddonIdentity({ detail, trust }: { detail: OrgAddonDetail; trust: AddonTrust | null }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="truncate font-mono text-[11px] text-muted-foreground">
          {detail.addonId}
        </span>
        <Badge variant={detail.enabled ? 'secondary' : 'outline'} data-testid="addon-state">
          {stateLabel(detail)}
        </Badge>
        {trust ? <Badge variant="outline">{ADDON_TRUST_LABEL[trust]}</Badge> : null}
        {detail.enabled ? <HealthValue health={detail.health} /> : null}
      </div>
      <AddonStateHint detail={detail} />
      {detail.lastError ? (
        <p
          className="wrap-anywhere rounded-md bg-destructive/5 px-3 py-2 font-mono text-[11px] text-destructive"
          data-testid="addon-hero-last-error"
        >
          {detail.lastError}
        </p>
      ) : null}
    </div>
  );
}

function AddonFacts({ detail }: { detail: OrgAddonDetail }) {
  return (
    <div className="flex flex-wrap gap-x-10 gap-y-3 border-t pt-4">
      <MetaItem
        label="Version"
        value={
          <span className="flex items-center gap-2">
            <span className="font-mono">{detail.version}</span>
            {detail.updateAvailable ? (
              <RowChip tone="warn">update {detail.updateAvailable}</RowChip>
            ) : null}
          </span>
        }
      />
      <MetaItem
        label="Runtime profile"
        value={runtimeProfileLabel(detail.manifest.runtimeProfile)}
      />
      <MetaItem label="Activation" value={activationLabel(detail.manifest.activation)} />
      {detail.manifest.license ? (
        <MetaItem label="License" value={detail.manifest.license} />
      ) : null}
      {detail.manifest.homepage ? (
        <MetaItem
          label="Homepage"
          value={
            <a
              className="inline-block max-w-64 truncate align-bottom text-primary underline-offset-4 hover:underline"
              href={detail.manifest.homepage}
              target="_blank"
              rel="noreferrer"
            >
              {detail.manifest.homepage}
            </a>
          }
        />
      ) : null}
    </div>
  );
}

function HealthValue({ health }: { health: OrgAddonHealth }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[13px]" data-testid="addon-health">
      <StatusDot tone={addonHealthTone(health)} label={addonHealthLabel(health)} />
      {addonHealthLabel(health)}
    </span>
  );
}

function AddonBannerBlock({ banner }: { banner: AddonBanner }) {
  const body = (
    <>
      {banner.detail ? <p className="text-xs leading-4">{banner.detail}</p> : null}
      {banner.notes && banner.notes.length > 0 ? (
        <ul className="flex list-disc flex-col gap-0.5 pl-4 text-xs leading-4">
          {banner.notes.map((note) => (
            <li key={note} className="wrap-anywhere">
              {note}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );

  if (banner.tone === 'danger') {
    return (
      <SettingsErrorBanner
        testId={`addon-banner-${banner.id}`}
        message={
          <div className="flex flex-col gap-1">
            <p className="font-medium">{banner.title}</p>
            {body}
          </div>
        }
      />
    );
  }
  if (banner.tone === 'warning') {
    return (
      <SettingsWarnBanner title={banner.title} testId={`addon-banner-${banner.id}`}>
        <div className="flex flex-col gap-1">{body}</div>
      </SettingsWarnBanner>
    );
  }
  return (
    <div
      role="status"
      className="flex flex-col gap-1 rounded-md border bg-muted/30 px-3 py-2"
      data-testid={`addon-banner-${banner.id}`}
    >
      <p className="font-medium text-sm">{banner.title}</p>
      {body}
    </div>
  );
}
