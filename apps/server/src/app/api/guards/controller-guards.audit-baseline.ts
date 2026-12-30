import { getGuardClasses, getRouteTable, isPublic } from '@harnesys/brix';
import { API_CONTROLLERS } from '../api.controllers.ts';
import { AddonHostAdminGuard } from './addon-host-admin.guard.ts';
import { AddonOrgAdminGuard } from './addon-org-admin.guard.ts';
import { DeskWriteGuard } from './desk-access.guard.ts';
import { HostAdminGuard } from './host-admin.guard.ts';
import { OrgAccessGuard } from './org-access.guard.ts';
import { OrgAccessOrTicketGuard } from './org-access-or-ticket.guard.ts';
import {
  AgentManageGuard,
  FleetInviteGuard,
  FleetManageGuard,
  HostPromoteGuard,
  SecretWriteGuard,
  SourceWriteGuard,
  TerminalOpenGuard,
} from './org-capability.guard.ts';
import { OrgUpdateGuard } from './org-update.guard.ts';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const ORG_MEMBERSHIP_GUARDS = new Set<string>([OrgAccessGuard.name, OrgAccessOrTicketGuard.name]);

const WRITE_CAPABILITY_GUARDS = new Set<string>([
  OrgUpdateGuard.name,
  DeskWriteGuard.name,
  AgentManageGuard.name,
  SourceWriteGuard.name,
  TerminalOpenGuard.name,
  FleetManageGuard.name,
  FleetInviteGuard.name,
  HostPromoteGuard.name,
  HostAdminGuard.name,
  AddonHostAdminGuard.name,
  AddonOrgAdminGuard.name,
  SecretWriteGuard.name,
]);

/**
 * Non-public `:orgId` handlers that verify session capabilities or node tickets inline
 * instead of via `OrgAccessGuard` / `OrgAccessOrTicketGuard`.
 */
export const INLINE_ORG_AUTH_ROUTES = new Set<string>([
  'HostBrowseController.browse',
  'HostBrowseController.createDir',
]);

/**
 * Audited baseline of non-public mutating `:orgId` handlers that enforce authorization inside
 * their handler/use-case, execute read-only POST queries, or mutate caller-personal state.
 * New mutating handlers must carry a declarative write guard rather than being added here
 * unless they explicitly enforce capability checks internally.
 */
export const HANDLER_AUTHORIZED_ORG_MUTATIONS = new Set<string>([
  // Member management checks member.invite / member.manage / privilege ceiling in use-cases.
  'MembersController.invite',
  'MembersController.update',
  'MembersController.revokeInvite',
  'MembersController.remove',
  'MembersController.resetPassword',
  // User-scoped connect OAuth/form sessions check principalId ownership.
  'ConnectController.start',
  'ConnectController.resume',
  'ConnectController.cancel',
  // Inline session capability or node-ticket authorization.
  'HostBrowseController.browse',
  'HostBrowseController.createDir',
  // Host/SSH management checks principal capabilities in use-cases.
  'HostDoctorController.doctor',
  'HostJobsController.provisionFleetNode',
  'HostJobsController.updateFleetNode',
  'HostJobsController.restartFleetNode',
  'HostJobsController.uninstallFleetNode',
  'HostsController.scanKey',
  'HostsController.test',
  'HostsController.generateKeyPair',
  'HostsController.create',
  'HostsController.update',
  'HostsController.remove',
  'HostsController.trustKey',
  'HostsController.check',
  // Source lifecycle endpoints check source.write or node-ticket authorization in handlers.
  'SourcesController.relocate',
  'SourcesController.detach',
  'SourceMaterializeController.attach',
  'SourceMaterializeController.prepareSource',
  'SourceWorktreesController.preview',
  'SourceWorktreesController.switchWorktree',
  'WorkspaceController.ensure',
  // Read-only desktop reveal action gated by SourceReadGuard.
  'ContentController.reveal',
  // Vault use-cases check secret.write on principal.
  'VaultController.put',
  'VaultController.remove',
  // Read-only dry-run workflow checks gated by DeskReadGuard.
  'WorkflowsController.validate',
  'WorkflowsController.preflight',
  // Read-only prompt enhancement LLM call gated by DeskReadGuard.
  'PromptsController.enhance',
  // Departments & escalation policies check org.update on principal in use-cases.
  'DepartmentsController.create',
  'DepartmentsController.update',
  'DepartmentsController.remove',
  'DepartmentsController.addMember',
  'DepartmentsController.updateMember',
  'DepartmentsController.removeMember',
  'EscalationPoliciesController.create',
  'EscalationPoliciesController.update',
  'EscalationPoliciesController.remove',
  // Read-only catalog availability check.
  'PluginsController.catalogCheck',
  // Read-only LSP language server queries / editor sync.
  'LspController.syncDocument',
  'LspController.diagnostics',
  'LspController.hover',
  'LspController.definition',
  'LspController.references',
  'LspController.completion',
  'LspController.completionResolve',
  // Add-on source & route controllers enforce add-on grants / capabilities internally.
  'AddonsOrgSourcesController.browse',
  'AddonsOrgSourcesController.attach',
  'AddonsOrgSourcesController.detach',
  'AddonsOrgSourcesController.refresh',
  'AddonRoutesController.post',
  'AddonRoutesController.put',
  'AddonRoutesController.patch',
  'AddonRoutesController.delete',
  // Thread, approval, board preview, dashboard, feed, notification & inbox handlers enforce
  // per-resource / actor / caller-scoped checks in their use-cases.
  'ThreadsController.create',
  'ThreadsController.createDm',
  'ThreadsController.updatePolicy',
  'ThreadsController.updateMeta',
  'ThreadsController.addAgent',
  'ThreadsController.removeAgent',
  'ThreadsController.updateBinding',
  'ThreadsController.deletePlan',
  'ThreadsController.remove',
  'ThreadsController.removeEvent',
  'ThreadsController.sendRun',
  'ThreadsController.sendAlias',
  'ThreadsController.cancel',
  'ThreadsController.retry',
  'ThreadsController.read',
  'ThreadsController.respond',
  'ThreadsController.reject',
  'ThreadArchiveController.archive',
  'ThreadArchiveController.unarchive',
  'ThreadMembersController.addMember',
  'ThreadMembersController.updateMember',
  'ThreadMembersController.removeMember',
  'ThreadMembersController.leave',
  'ThreadMembersController.visibility',
  'ThreadMembersController.readState',
  'ThreadMembersController.addParticipant',
  'ThreadMembersController.removeParticipant',
  'ThreadHistoryController.stopDelegate',
  'ThreadIssueController.updateIssue',
  'ThreadFilesController.writeContent',
  'ThreadMessageRatingsController.set',
  'ThreadMessageRatingsController.remove',
  'ApprovalsController.decide',
  'BoardsController.previewRules',
  'DashboardsController.create',
  'DashboardsController.sourceTest',
  'DashboardsController.update',
  'DashboardsController.archive',
  'DashboardsController.unarchive',
  'DashboardsController.remove',
  'DashboardsController.addWidget',
  'DashboardsController.patchWidget',
  'DashboardsController.writeWidgetState',
  'DashboardsController.removeWidget',
  'DashboardsController.layout',
  'DashboardsController.activate',
  'DashboardsController.invoke',
  'FeedsController.preferences',
  'FeedsController.create',
  'FeedsController.upload',
  'FeedsController.removeAttachment',
  'FeedsController.createManualEntry',
  'FeedsController.markRead',
  'FeedsController.update',
  'FeedsController.archive',
  'FeedsController.unarchive',
  'FeedsController.remove',
  'NotificationsController.markNotificationRead',
  'NotificationSettingsController.updateChannelSettings',
  'NotificationSettingsController.registerPushSubscription',
  'NotificationSettingsController.unregisterPushSubscription',
  'NotificationSettingsController.sendTest',
  'InboxController.markNotificationRead',
  'InboxController.markAll',
  'InboxController.removeNotification',
  'InboxController.archiveNotification',
  'InboxController.unarchiveNotification',
  'InboxController.archiveApproval',
  'InboxController.unarchiveApproval',
]);

export interface OrgRouteEntry {
  id: string;
  method: string;
  path: string;
  guards: string[];
}

export function nonPublicOrgRoutes(): OrgRouteEntry[] {
  const entries: OrgRouteEntry[] = [];
  for (const controller of API_CONTROLLERS) {
    for (const route of getRouteTable(controller)) {
      if (!route.path.includes(':orgId') || isPublic(controller, route.handlerName)) {
        continue;
      }
      entries.push({
        id: `${controller.name}.${route.handlerName}`,
        method: route.method,
        path: route.path,
        guards: getGuardClasses(controller, route.handlerName).map((guard) => guard.name),
      });
    }
  }
  return entries;
}

export function auditOrgRoutes(
  routes: OrgRouteEntry[],
  requiredGuards: ReadonlySet<string>,
  allowlist: ReadonlySet<string>,
): { violations: string[]; staleAllowlist: string[] } {
  const violations: string[] = [];
  const seen = new Set<string>();
  for (const route of routes) {
    if (route.guards.some((guard) => requiredGuards.has(guard))) {
      continue;
    }
    if (allowlist.has(route.id)) {
      seen.add(route.id);
      continue;
    }
    violations.push(`${route.id} (${route.method} ${route.path})`);
  }
  const staleAllowlist = [...allowlist].filter((id) => !seen.has(id));
  return { violations, staleAllowlist };
}

export function auditOrgMembershipGuards(): { violations: string[]; staleAllowlist: string[] } {
  return auditOrgRoutes(nonPublicOrgRoutes(), ORG_MEMBERSHIP_GUARDS, INLINE_ORG_AUTH_ROUTES);
}

export function auditOrgMutatingGuards(): { violations: string[]; staleAllowlist: string[] } {
  const mutating = nonPublicOrgRoutes().filter((route) => MUTATING_METHODS.has(route.method));
  return auditOrgRoutes(mutating, WRITE_CAPABILITY_GUARDS, HANDLER_AUTHORIZED_ORG_MUTATIONS);
}
