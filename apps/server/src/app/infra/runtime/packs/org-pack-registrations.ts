import type { CapabilityScope, HostEngineEntry, ProcessJobRegistry } from 'harnesys';
import {
  agentsCapability,
  automationsCapability,
  coreCapability,
  dashboardsCapability,
  decisionCapability,
  directoryCapability,
  filesCapability,
  imageCapability,
  issuesCapability,
  managerCapability,
  mcpCapability,
  orgAdminCapability,
  planCapability,
  registerPack,
  shellCapability,
  signalsCapability,
  sourcesCapability,
} from 'harnesys';
import { lspCapability } from 'harnesys/lsp';
import { skillsCapability } from 'harnesys/skills';
import { LspPort } from '../../../domain/lsp/lsp.port.ts';
import { isHostWired } from '../../../domain/runtime/org-pack-list.ts';
import { scopedLspPort } from '../../lsp/scoped-lsp.port.ts';
import { OrgMemorySettingsStore } from '../../memory/org-memory-settings.store.ts';
import { ThreadPlanStoreAdapter } from '../../thread/thread-plan-store.adapter.ts';
import { getHostToolScope } from '../host-tool-scope.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';
import { OrgBoardPort } from './org-board.port.ts';
import { OrgDashboardsPackPort } from './org-dashboards.pack.port.ts';
import { OrgDecisionPort } from './org-decision.port.ts';
import { OrgImageGenerationPort } from './org-image.port.ts';
import { OrgIssuePort } from './org-issue.port.ts';
import { OrgManagerPort } from './org-manager.port.ts';
import {
  knowledgeRegistration,
  memoryRegistration,
  threadAttachmentPortOf,
  threadFileLinkPortOf,
  threadsRegistration,
  webRegistration,
} from './org-pack-registrations.helpers.ts';
import { OrgPlanPort } from './org-plan.port.ts';
import { OrgSkillsPackPort } from './org-skills.pack.port.ts';
import { OrgSourcesPort } from './org-sources.pack.port.ts';
import { sshHostGateOf } from './ssh-host-gate.ts';
import { sshTargetResolverOf } from './ssh-target-resolver.ts';
import type { WireOrgPacksDeps } from './wire-org-packs.ts';

export interface WireOrgPackContext {
  deps: WireOrgPacksDeps;
  lsp?: LspPort;
  engineSnapshot?: HostEngineEntry[];
  jobs: ProcessJobRegistry;
  agentsPort: OrgAgentsCatalogPort;
  stubScope: () => CapabilityScope;
  liveScope: () => CapabilityScope;
}

export function registrationForPack(packName: string, ctx: WireOrgPackContext) {
  if (!isHostWired(packName)) {
    return undefined;
  }
  switch (packName) {
    case 'core':
      return registerPack(coreCapability, {
        ports: ctx.deps.inbox === undefined ? {} : { inbox: ctx.deps.inbox },
        resolveScope: ctx.liveScope,
      });
    case 'files':
      return filesRegistration(ctx);
    case 'image':
      return imageRegistration(ctx);
    case 'decision':
      return decisionRegistration(ctx);
    case 'shell':
      return shellRegistration(ctx);
    case 'web':
      return webRegistration(ctx);
    case 'lsp':
      return lspRegistration(ctx);
    case 'agents':
      return registerPack(agentsCapability, {
        ports: { agents: ctx.agentsPort },
        resolveScope: ctx.liveScope,
      });
    case 'mcp':
      return mcpRegistration(ctx);
    case 'plan':
      return planRegistration(ctx);
    case 'pin-memory':
    case 'semantic-memory':
      return memoryRegistration(packName, ctx);
    case 'threads':
      return threadsRegistration(ctx);
    case 'issues':
      return issuesRegistration(ctx);
    case 'directory':
      return directoryRegistration(ctx);
    case 'org-admin':
      return orgAdminRegistration(ctx);
    case 'signals':
      return signalsRegistration(ctx);
    case 'automations':
      return automationsRegistration(ctx);
    case 'manager':
      return managerRegistration(ctx);
    case 'dashboards':
      return dashboardsRegistration(ctx);
    case 'knowledge-memory':
      return knowledgeRegistration(ctx);
    case 'skills':
      return skillsRegistration(ctx);
    case 'sources':
      return sourcesRegistration(ctx);
    default:
      return undefined;
  }
}

function filesRegistration(ctx: WireOrgPackContext) {
  const attachments = threadAttachmentPortOf(ctx);
  const links = threadFileLinkPortOf(ctx);
  if (!attachments || !links) {
    return registerPack(filesCapability, { resolveScope: ctx.stubScope });
  }
  return registerPack(filesCapability, {
    ports: { attachments, links, resolveScope: ctx.liveScope },
    resolveScope: ctx.stubScope,
  });
}

function imageRegistration(ctx: WireOrgPackContext) {
  const { secrets, layout, providers, models } = ctx.deps;
  const attachments = threadAttachmentPortOf(ctx);
  if (!secrets || !layout || !attachments) {
    return undefined;
  }
  return registerPack(imageCapability, {
    ports: {
      image: new OrgImageGenerationPort({
        orgId: ctx.deps.orgId,
        providers,
        models,
        catalog: ctx.deps.catalog,
        secrets,
        attachments,
      }),
    },
    resolveScope: ctx.liveScope,
  });
}

function decisionRegistration(ctx: WireOrgPackContext) {
  const { secrets, providers, models } = ctx.deps;
  if (!secrets) {
    return undefined;
  }
  const persistence = ctx.deps.persistence;
  const settings = persistence === undefined ? undefined : new OrgMemorySettingsStore(persistence);
  const decisionModelId =
    settings === undefined ? undefined : () => settings.decisionModelId(ctx.deps.orgId);
  const quota = ctx.deps.modelQuotaFactory?.forOrg(ctx.deps.orgId);
  return registerPack(decisionCapability, {
    ports: {
      decision: new OrgDecisionPort({
        providers,
        models,
        secrets,
        ...(quota === undefined ? {} : { quota }),
        ...(decisionModelId === undefined ? {} : { decisionModelId }),
      }),
    },
    resolveScope: ctx.liveScope,
  });
}

function shellRegistration(ctx: WireOrgPackContext) {
  const { hostConnections, sshMaster } = ctx.deps;
  const resolveSshTarget =
    hostConnections === undefined || sshMaster === undefined
      ? undefined
      : sshTargetResolverOf({
          orgId: ctx.deps.orgId,
          connections: hostConnections,
          master: sshMaster,
        });
  const listRemoteHosts =
    hostConnections === undefined
      ? undefined
      : async () =>
          (await hostConnections.list(ctx.deps.orgId)).map((connection) => ({
            name: connection.name,
            host: connection.transport.host,
            port: connection.transport.port,
            username: connection.transport.username,
            state: connection.status.state,
            fleetNode: connection.nodeId !== null || connection.fleet !== null,
          }));
  return registerPack(shellCapability, {
    ports: {
      jobs: ctx.jobs,
      resolveOrgId: () => getHostToolScope()?.orgId ?? ctx.deps.orgId,
      resolveThreadId: () => getHostToolScope()?.threadId,
      sshHostApproved: sshHostGateOf(
        ctx.deps.permissionRules,
        ctx.deps.orgId,
        () => getHostToolScope()?.agentId,
      ),
      ...(resolveSshTarget === undefined ? {} : { resolveSshTarget }),
      ...(listRemoteHosts === undefined ? {} : { listRemoteHosts }),
      onPtyJob: (record) => ctx.deps.terminalSessions?.upsertExternal(record),
      onSessionSpawned: (record) => ctx.deps.terminalSessions?.upsertExternal(record),
      ...(ctx.deps.reportJobExit === undefined ? {} : { reportJobExit: ctx.deps.reportJobExit }),
    },
    resolveScope: ctx.stubScope,
  });
}

function lspRegistration(ctx: WireOrgPackContext) {
  if (ctx.lsp === undefined) {
    return undefined;
  }
  return registerPack(lspCapability, {
    ports: { lsp: scopedLspPort(ctx.lsp) },
    resolveScope: ctx.stubScope,
  });
}

function planRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.persistence) {
    return undefined;
  }
  return registerPack(planCapability, {
    ports: {
      plan: new OrgPlanPort(new ThreadPlanStoreAdapter(ctx.deps.persistence), ctx.deps.planEvents),
    },
    resolveScope: ctx.liveScope,
  });
}

function issuesRegistration(ctx: WireOrgPackContext) {
  const tracker =
    ctx.deps.issueTracker ?? (ctx.deps.issues ? new OrgIssuePort(ctx.deps.issues) : null);
  const watchdog =
    ctx.deps.boardWatchdog ?? (ctx.deps.issues ? new OrgBoardPort(ctx.deps.issues) : null);
  if (!tracker || !watchdog) {
    return undefined;
  }
  return registerPack(issuesCapability, {
    ports: { issues: tracker, watchdog },
    resolveScope: ctx.liveScope,
  });
}

function directoryRegistration(ctx: WireOrgPackContext) {
  const directory = ctx.deps.directory;
  if (!directory) {
    return undefined;
  }
  return registerPack(directoryCapability, {
    ports: { directory },
    resolveScope: ctx.liveScope,
  });
}

function orgAdminRegistration(ctx: WireOrgPackContext) {
  const admin = ctx.deps.orgAdmin;
  if (!admin) {
    return undefined;
  }
  return registerPack(orgAdminCapability, {
    ports: { admin },
    resolveScope: ctx.liveScope,
  });
}

function signalsRegistration(ctx: WireOrgPackContext) {
  const tools = ctx.deps.signals;
  if (!tools) {
    return undefined;
  }
  return registerPack(signalsCapability, {
    ports: { signals: tools.store, wake: tools.wake },
    resolveScope: ctx.liveScope,
  });
}

function automationsRegistration(ctx: WireOrgPackContext) {
  const automations = ctx.deps.automations;
  if (!automations) {
    return undefined;
  }
  return registerPack(automationsCapability, {
    ports: { automations },
    resolveScope: ctx.liveScope,
  });
}

function managerRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.manager) {
    return undefined;
  }
  return registerPack(managerCapability, {
    ports: { observation: new OrgManagerPort(ctx.deps.manager) },
    resolveScope: ctx.liveScope,
  });
}

function dashboardsRegistration(ctx: WireOrgPackContext) {
  const deps = ctx.deps.dashboards;
  if (!deps) {
    return undefined;
  }
  return registerPack(dashboardsCapability, {
    ports: { dashboards: new OrgDashboardsPackPort(deps) },
    resolveScope: ctx.liveScope,
  });
}

function skillsRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.skills) {
    return undefined;
  }
  return registerPack(skillsCapability, {
    ports: new OrgSkillsPackPort(ctx.deps.skills),
    resolveScope: ctx.liveScope,
  });
}

function sourcesRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.sourcesPack) {
    return undefined;
  }
  return registerPack(sourcesCapability, {
    ports: { sources: new OrgSourcesPort(ctx.deps.sourcesPack) },
    resolveScope: ctx.liveScope,
  });
}

function mcpRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.mcpManage) {
    return undefined;
  }
  return registerPack(mcpCapability, {
    ports: { mcp: ctx.deps.mcpManage },
    resolveScope: ctx.liveScope,
  });
}
