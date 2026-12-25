import type { HostEngineEntry, PackRegistration, RunEventStore } from 'harnesys';
import { dashboardsToolsDeps } from '../../../application/dashboards/dashboard-tools.holder.ts';
import { feedsToolsDeps } from '../../../application/feeds/feed-tools.holder.ts';
import type { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import { isHostWired } from '../../../domain/runtime/org-pack-list.ts';
import type { OrgRuntimeDeps } from '../org-runtime.types.ts';
import type { PendingThreadReports } from '../pending-thread-reports.ts';
import { hostAgentWrites } from './org-agent-writes.ts';
import { createOrgAgentPaths } from './org-agents-paths.ts';
import type { OrgSourcesDeps, SourceHostNames } from './org-sources.pack.port.ts';
import { terminalExitReportOf } from './terminal-exit-report.ts';
import type { WireOrgPacksDeps } from './wire-org-packs.ts';

function threadWorkspaceInput(deps: OrgRuntimeDeps): Pick<WireOrgPacksDeps, 'threadWorkspace'> {
  return deps.threadWorkspace === undefined ? {} : { threadWorkspace: deps.threadWorkspace };
}

function holderPackInputs(): Partial<WireOrgPacksDeps> {
  const dashboards = dashboardsToolsDeps();
  const feeds = feedsToolsDeps();
  return {
    ...(dashboards === undefined ? {} : { dashboards }),
    ...(feeds === undefined ? {} : { feeds }),
  };
}

export function orgPackInputs(
  deps: OrgRuntimeDeps,
  engineSnapshot?: HostEngineEntry[],
  events?: RunEventStore,
  pendingReports?: PendingThreadReports,
): WireOrgPacksDeps {
  const sessions = deps.terminalSessions;
  const reportJobExit = terminalExitReportOf({
    orgId: deps.orgId,
    executor: deps.executor,
    threadMembers: deps.threadMembers,
    actors: deps.actors,
    ...(pendingReports === undefined ? {} : { pendingReports }),
    logger: deps.logger,
    ...(sessions === undefined
      ? {}
      : { readOutput: (jobId: string) => sessions.jobRegistry().read(jobId)?.text }),
  });
  return {
    orgId: deps.orgId,
    ...holderPackInputs(),
    ...(engineSnapshot !== undefined ? { engineSnapshot } : {}),
    layout: deps.layout,
    persistence: deps.persistence,
    agents: deps.agents,
    threads: deps.threads,
    ...threadWorkspaceInput(deps),
    threadMembers: deps.threadMembers,
    actors: deps.actors,
    transactions: deps.transactions,
    ...(events !== undefined ? { events } : {}),
    providers: deps.providers,
    models: deps.models,
    catalog: deps.catalog,
    profiles: deps.profiles,
    sources: deps.sources,
    materializations: deps.materializations,
    ...(deps.worktrees !== undefined ? { worktrees: deps.worktrees } : {}),
    ...sourcesPackOf(deps),
    sourceLocation: deps.sourceLocation,
    machineConfig: deps.machineConfig,
    planEvents: deps.planEvents,
    ...optionalInputs(deps),
    writes: hostAgentWrites(deps),
    ...(deps.agentChangeStore === undefined ? {} : { agentChangeStore: deps.agentChangeStore }),
    ...(deps.agentChangeRevert === undefined ? {} : { agentChangeRevert: deps.agentChangeRevert }),
    ...(deps.agentChangeList === undefined ? {} : { agentChangeList: deps.agentChangeList }),
    ...(deps.approvalRequests === undefined ? {} : { approvalRequests: deps.approvalRequests }),
    ...(deps.approvals === undefined ? {} : { approvals: deps.approvals }),
    ...(deps.orgAudit === undefined ? {} : { orgAudit: deps.orgAudit }),
    plugins: deps.plugins,
    orgSettings: deps.orgSettings,
    mcpManage: deps.mcpManage,
    modes: deps.modes,
    ...(deps.packRegistry !== undefined ? { packRegistry: deps.packRegistry } : {}),
    ...(deps.browserLogin !== undefined ? { browserLogin: deps.browserLogin } : {}),
    ...(reportJobExit === undefined ? {} : { reportJobExit }),
    logger: deps.logger,
  };
}

export function sourceHostNamesOf(deps: OrgRuntimeDeps): SourceHostNames | undefined {
  const nodes = deps.nodes;
  const connections = deps.hostConnections;
  if (nodes === undefined || connections === undefined) {
    return undefined;
  }
  return {
    hosts: async (orgId) =>
      new Map((await nodes.list(orgId)).map((node) => [node.id, node.name] as const)),
    connections: async (orgId) =>
      new Map((await connections.list(orgId)).map((row) => [row.id, row.name] as const)),
    findHostId: async (orgId, name) => (await nodes.findByName(orgId, name))?.id ?? null,
  };
}

export function sourcesPackOf(deps: OrgRuntimeDeps): { sourcesPack?: OrgSourcesDeps } {
  const paths =
    deps.layout !== undefined &&
    deps.sources !== undefined &&
    deps.materializations !== undefined &&
    deps.worktrees !== undefined
      ? createOrgAgentPaths({
          orgId: deps.orgId,
          layout: deps.layout,
          sources: deps.sources,
          materializations: deps.materializations,
          worktrees: deps.worktrees,
        })
      : undefined;
  const hostNames = sourceHostNamesOf(deps);
  const extra = {
    ...(paths === undefined ? {} : { paths }),
    ...(hostNames === undefined ? {} : { hostNames }),
  };
  if (deps.sourcesPack === undefined && Object.keys(extra).length === 0) {
    return {};
  }
  return {
    sourcesPack: {
      ...deps.sourcesPack,
      ...extra,
    } as OrgSourcesDeps,
  };
}

export function sshHostInputs(deps: OrgRuntimeDeps): Partial<WireOrgPacksDeps> {
  return {
    ...(deps.hostConnections === undefined ? {} : { hostConnections: deps.hostConnections }),
    ...(deps.sshMaster === undefined ? {} : { sshMaster: deps.sshMaster }),
  };
}

export function triggerInputs(deps: OrgRuntimeDeps): Partial<WireOrgPacksDeps> {
  return {
    ...(deps.triggerInstances ? { triggerInstances: deps.triggerInstances } : {}),
    ...(deps.automations ? { automations: deps.automations } : {}),
    ...(deps.threadMembership ? { threadMembership: deps.threadMembership } : {}),
    ...(deps.threadAuthoring ? { threadAuthoring: deps.threadAuthoring } : {}),
  };
}

export function optionalInputs(deps: OrgRuntimeDeps): Partial<WireOrgPacksDeps> {
  return {
    ...(deps.modelGateFactory === undefined ? {} : { modelGateFactory: deps.modelGateFactory }),
    ...(deps.permissionRules !== undefined ? { permissionRules: deps.permissionRules } : {}),
    ...(deps.terminalSessions !== undefined ? { terminalSessions: deps.terminalSessions } : {}),
    ...sshHostInputs(deps),
    ...triggerInputs(deps),
    ...(deps.deskEvents ? { deskEvents: deps.deskEvents } : {}),
    ...(deps.secrets ? { secrets: deps.secrets } : {}),
    ...(deps.knowledge ? { knowledge: deps.knowledge } : {}),
    ...(deps.issues ? { issues: deps.issues } : {}),
    ...(deps.boardWatchdog ? { boardWatchdog: deps.boardWatchdog } : {}),
    directory: deps.directory,
    orgAdmin: deps.orgAdmin,
    inbox: deps.inbox,
    ...(deps.manager ? { manager: deps.manager } : {}),
    ...(deps.evalLab ? { evalLab: deps.evalLab } : {}),
    ...(deps.skills ? { skills: deps.skills } : {}),
    ...(deps.lsp ? { lsp: deps.lsp } : {}),
    ...(deps.executor ? { executor: deps.executor } : {}),
  };
}

export function mergePackRegistry(
  host: PackRegistration[],
  registry: PackRegistryPort | undefined,
): PackRegistration[] {
  if (registry === undefined) {
    return host;
  }
  const addons = registry
    .registrations()
    .filter((registration) => !isHostWired(registration.pack.name));
  return [...host, ...addons];
}
