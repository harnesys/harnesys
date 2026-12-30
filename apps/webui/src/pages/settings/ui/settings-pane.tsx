import { lazy } from 'react';
import type { WindowSettingsCategory } from '@/shared/config/routes';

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
const AutoModePage = lazy(() =>
  import('@/features/manage-auto-mode').then((module) => ({
    default: module.AutoModePage,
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

export function SettingsPane({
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
    case 'auto-mode':
      return <AutoModePage key={orgId} orgId={orgId} />;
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
