import { useQuery } from '@tanstack/react-query';
import { MenuIcon } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { orgAddonDetailQuery } from '@/shared/api/addons';
import { catalogQuery } from '@/shared/api/apps';
import {
  parseWindowSettingsCategory,
  studioPath,
  type WindowSettingsCategory,
} from '@/shared/config/routes';
import { findSettingsGroupLabel, findSettingsItem } from '@/shared/config/settings-nav';
import { useDesktopTitlebarMode } from '@/shared/lib/use-desktop-titlebar';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/shared/ui/breadcrumb';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { SettingsNavDrawer } from './ui/settings-nav-drawer';
import { SettingsNavSidebar } from './ui/settings-nav-sidebar';

const AppearancePane = lazy(() =>
  import('@/features/appearance/appearance-pane').then((module) => ({
    default: module.AppearancePane,
  })),
);
const VcsPane = lazy(() =>
  import('@/features/manage-vcs/ui/vcs-pane').then((module) => ({ default: module.VcsPane })),
);
const ChatSettingsPane = lazy(() =>
  import('@/features/manage-chat-settings/ui/chat-settings-pane').then((module) => ({
    default: module.ChatSettingsPane,
  })),
);
const EditorSettingsPane = lazy(() =>
  import('@/features/manage-editor-settings/ui/editor-settings-pane').then((module) => ({
    default: module.EditorSettingsPane,
  })),
);
const NotificationSettingsPane = lazy(() =>
  import('@/features/manage-notification-settings/ui/notification-settings-pane').then(
    (module) => ({
      default: module.NotificationSettingsPane,
    }),
  ),
);
const OrgGeneralPane = lazy(() =>
  import('@/features/manage-org-general/org-general-pane').then((module) => ({
    default: module.OrgGeneralPane,
  })),
);
const OrgStructurePane = lazy(() =>
  import('@/features/manage-structure').then((module) => ({
    default: module.OrgStructurePane,
  })),
);
const EscalationPoliciesPage = lazy(() =>
  import('@/features/manage-structure').then((module) => ({
    default: module.EscalationPoliciesPage,
  })),
);
const OrgPeoplePane = lazy(() =>
  import('@/features/manage-members').then((module) => ({ default: module.OrgPeoplePane })),
);
const HostsPage = lazy(() =>
  import('@/features/manage-hosts/hosts-page').then((module) => ({ default: module.HostsPage })),
);
const ProfilesPane = lazy(() =>
  import('@/features/manage-fleet/profiles-pane').then((module) => ({
    default: module.ProfilesPane,
  })),
);
const OrgBrowserPane = lazy(() =>
  import('@/features/manage-org-browser/org-browser-pane').then((module) => ({
    default: module.OrgBrowserPane,
  })),
);
const OrgSkillsPane = lazy(() =>
  import('@/features/manage-org-skills/org-skills-pane').then((module) => ({
    default: module.OrgSkillsPane,
  })),
);
const OrgMcpPane = lazy(() =>
  import('@/features/manage-org-mcp/org-mcp-pane').then((module) => ({
    default: module.OrgMcpPane,
  })),
);
const OrgModePresetsPane = lazy(() =>
  import('@/features/manage-org-mode-presets/org-mode-presets-pane').then((module) => ({
    default: module.OrgModePresetsPane,
  })),
);
const MemorySettingsPage = lazy(() =>
  import('@/features/manage-org-memory').then((module) => ({
    default: module.MemorySettingsPage,
  })),
);
const ContentGuardPage = lazy(() =>
  import('@/features/manage-content-guard').then((module) => ({
    default: module.ContentGuardPage,
  })),
);
const OrgPluginsPane = lazy(() =>
  import('@/features/manage-org-plugins/org-plugins-pane').then((module) => ({
    default: module.OrgPluginsPane,
  })),
);
const OrgPackagesPane = lazy(() =>
  import('@/features/manage-org-packages/org-packages-pane').then((module) => ({
    default: module.OrgPackagesPane,
  })),
);
const OrgLspPane = lazy(() =>
  import('@/features/manage-org-lsp/org-lsp-pane').then((module) => ({
    default: module.OrgLspPane,
  })),
);
const OrgToolchainPane = lazy(() =>
  import('@/features/manage-org-toolchain/org-toolchain-pane').then((module) => ({
    default: module.OrgToolchainPane,
  })),
);
const ManageAddonsPane = lazy(() =>
  import('@/features/manage-addons/manage-addons-pane').then((module) => ({
    default: module.ManageAddonsPane,
  })),
);
const AppProviderPane = lazy(() =>
  import('@/features/manage-apps/ui/provider-page').then((module) => ({
    default: module.AppProviderPane,
  })),
);
const AddonDetailPane = lazy(() =>
  import('@/features/manage-addons/addon-detail-page').then((module) => ({
    default: module.AddonDetailPane,
  })),
);
const AppsPane = lazy(() =>
  import('@/features/manage-apps/apps-pane').then((module) => ({ default: module.AppsPane })),
);
const ModelsPane = lazy(() =>
  import('@/features/manage-project-settings/ui/models-pane').then((module) => ({
    default: module.ModelsPane,
  })),
);
const VaultPane = lazy(() =>
  import('@/features/manage-vault/vault-pane').then((module) => ({ default: module.VaultPane })),
);
const UsagePane = lazy(() =>
  import('@/features/manage-usage').then((module) => ({ default: module.UsagePane })),
);
const LimitsPane = lazy(() =>
  import('@/features/manage-limits').then((module) => ({ default: module.LimitsPane })),
);
const AccountPane = lazy(() =>
  import('@/features/manage-account').then((module) => ({ default: module.AccountPane })),
);
const OrgAuditPane = lazy(() =>
  import('@/features/manage-audit').then((module) => ({ default: module.OrgAuditPane })),
);
const UpdatePane = lazy(() =>
  import('@/features/app-update').then((module) => ({ default: module.UpdatePane })),
);
const InstallPane = lazy(() =>
  import('@/features/pwa').then((module) => ({ default: module.InstallPane })),
);
const SupportPane = lazy(() =>
  import('@/features/support/ui/support-pane').then((module) => ({ default: module.SupportPane })),
);

export function SettingsPage() {
  const { orgId, category, providerId, addonId } = useParams();
  const navigate = useNavigate();
  const active = parseWindowSettingsCategory(detailCategory(providerId, addonId, category));
  const detailId = providerId ?? addonId;
  const meta = findSettingsItem(active);
  const groupLabel = findSettingsGroupLabel(active);
  const [navOpen, setNavOpen] = useState(false);
  useDesktopTitlebarMode('integrated');

  if (!orgId) {
    return null;
  }

  return (
    <div
      className="flex h-svh min-h-0 w-full flex-col bg-background md:flex-row"
      data-testid="settings-page"
    >
      <SettingsNavSidebar
        orgId={orgId}
        active={active}
        onSelect={(next) => {
          void navigate(studioPath.settings(orgId, parseWindowSettingsCategory(next)));
        }}
      />
      <SettingsNavDrawer
        orgId={orgId}
        active={active}
        open={navOpen}
        onOpenChange={setNavOpen}
        onSelect={(next) => {
          void navigate(studioPath.settings(orgId, parseWindowSettingsCategory(next)));
        }}
      />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className="settings-main-header flex h-12 shrink-0 items-center gap-2 border-b px-3 md:px-8"
          data-window-drag-region=""
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ml-1 shrink-0 md:hidden"
            title="Settings navigation"
            aria-label="Open settings navigation"
            data-testid="settings-nav-open"
            onClick={() => setNavOpen(true)}
          >
            <MenuIcon />
          </Button>
          <Breadcrumb className="min-w-0 flex-1">
            <BreadcrumbList className="gap-2 text-xs">
              {groupLabel ? (
                <>
                  <BreadcrumbItem>{groupLabel}</BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              ) : null}
              {detailId ? (
                <>
                  <BreadcrumbItem>
                    <BreadcrumbLink render={<Link to={studioPath.settings(orgId, active)} />}>
                      {meta?.label ?? active}
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage className="font-medium">
                      {providerId ? (
                        <ProviderCrumb orgId={orgId} providerId={providerId} />
                      ) : (
                        <AddonCrumb orgId={orgId} addonId={addonId ?? ''} />
                      )}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              ) : (
                <BreadcrumbItem>
                  <BreadcrumbPage className="font-medium">{meta?.label ?? active}</BreadcrumbPage>
                </BreadcrumbItem>
              )}
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div
            className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-8 px-4 py-6 md:px-6 md:py-8"
            data-testid={`settings-pane-${active}`}
          >
            <Suspense fallback={<Spinner className="mx-auto my-12 size-5" />}>
              <SettingsPane
                category={active}
                orgId={orgId}
                providerId={providerId}
                addonId={addonId}
              />
            </Suspense>
          </div>
        </div>
      </main>
    </div>
  );
}

function detailCategory(
  providerId: string | undefined,
  addonId: string | undefined,
  category: string | undefined,
): string | undefined {
  if (providerId) {
    return 'apps';
  }
  if (addonId) {
    return 'addons';
  }
  return category;
}

function ProviderCrumb({ orgId, providerId }: { orgId: string; providerId: string }) {
  const catalog = useQuery(catalogQuery(orgId));
  return <>{catalog.data?.providers.find((item) => item.id === providerId)?.label ?? providerId}</>;
}

function AddonCrumb({ orgId, addonId }: { orgId: string; addonId: string }) {
  const detail = useQuery(orgAddonDetailQuery(orgId, addonId));
  return <>{detail.data?.title ?? addonId}</>;
}

function SettingsPane({
  category,
  orgId,
  providerId,
  addonId,
}: {
  category: WindowSettingsCategory;
  orgId: string;
  providerId: string | undefined;
  addonId: string | undefined;
}) {
  switch (category) {
    case 'appearance':
      return <AppearancePane />;
    case 'vcs':
      return <VcsPane key={orgId} orgId={orgId} />;
    case 'chat':
      return <ChatSettingsPane />;
    case 'editor':
      return <EditorSettingsPane />;
    case 'notifications':
      return <NotificationSettingsPane />;
    case 'general':
      return <OrgGeneralPane key={orgId} orgId={orgId} />;
    case 'structure':
      return <OrgStructurePane key={orgId} orgId={orgId} />;
    case 'escalations':
      return <EscalationPoliciesPage key={orgId} orgId={orgId} />;
    case 'members':
      return <OrgPeoplePane key={orgId} orgId={orgId} />;
    case 'hosts':
      return <HostsPage key={orgId} orgId={orgId} />;
    case 'profiles':
      return <ProfilesPane orgId={orgId} />;
    case 'browser':
      return <OrgBrowserPane orgId={orgId} />;
    case 'skills':
      return <OrgSkillsPane orgId={orgId} />;
    case 'mcp':
      return <OrgMcpPane orgId={orgId} />;
    case 'modes':
      return <OrgModePresetsPane orgId={orgId} />;
    case 'memory':
      return <MemorySettingsPage key={orgId} orgId={orgId} />;
    case 'guard':
      return <ContentGuardPage key={orgId} orgId={orgId} />;
    case 'plugins':
      return <OrgPluginsPane orgId={orgId} />;
    case 'packages':
      return <OrgPackagesPane orgId={orgId} />;
    case 'lsp':
      return <OrgLspPane orgId={orgId} />;
    case 'toolchain':
      return <OrgToolchainPane orgId={orgId} />;
    case 'addons':
      if (addonId) {
        return <AddonDetailPane key={`${orgId}-${addonId}`} orgId={orgId} addonId={addonId} />;
      }
      return <ManageAddonsPane key={orgId} orgId={orgId} />;
    case 'apps':
      if (providerId) {
        return (
          <AppProviderPane key={`${orgId}-${providerId}`} orgId={orgId} providerId={providerId} />
        );
      }
      return <AppsPane key={orgId} orgId={orgId} />;
    case 'providers':
      return <ModelsPane orgId={orgId} />;
    case 'secrets':
      return <VaultPane key={orgId} orgId={orgId} />;
    case 'usage':
      return <UsagePane orgId={orgId} />;
    case 'limits':
      return <LimitsPane key={orgId} orgId={orgId} />;
    case 'account':
      return <AccountPane />;
    case 'audit':
      return <OrgAuditPane key={orgId} orgId={orgId} />;
    case 'updates':
      return <UpdatePane />;
    case 'install':
      return <InstallPane />;
    case 'support':
      return <SupportPane />;
  }
}
