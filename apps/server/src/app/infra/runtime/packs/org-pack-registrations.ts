import type { CapabilityScope, HostEngineEntry, ProcessJobRegistry } from 'harnesys';
import {
  agentsCapability,
  coreCapability,
  decisionCapability,
  filesCapability,
  imageCapability,
  registerPack,
  shellCapability,
} from 'harnesys';
import { lspCapability } from 'harnesys/lsp';
import { LspPort } from '../../../domain/lsp/lsp.port.ts';
import { isHostWired } from '../../../domain/runtime/org-pack-list.ts';
import { scopedLspPort } from '../../lsp/scoped-lsp.port.ts';
import { OrgMemorySettingsStore } from '../../memory/org-memory-settings.store.ts';
import { recordModelCall } from '../../usage/record-model-call.ts';
import { getHostToolScope } from '../host-tool-scope.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';
import { OrgDecisionPort } from './org-decision.port.ts';
import { OrgImageGenerationPort } from './org-image.port.ts';
import {
  knowledgeRegistration,
  memoryRegistration,
  threadAttachmentPortOf,
  threadFileLinkPortOf,
  threadsRegistration,
  webRegistration,
} from './org-pack-registrations.helpers.ts';
import { issuesRegistration, planRegistration } from './org-pack-registrations.issue-plan.ts';
import {
  automationsRegistration,
  contentGuardRegistration,
  dashboardsRegistration,
  directoryRegistration,
  feedsRegistration,
  managerRegistration,
  mcpRegistration,
  orgAdminRegistration,
  skillsRegistration,
  sourcesRegistration,
  workflowsRegistration,
} from './org-pack-registrations.packs.ts';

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
        ports: {
          ...(ctx.deps.inbox === undefined ? {} : { inbox: ctx.deps.inbox }),
          jobs: ctx.jobs,
        },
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
    case 'automations':
      return automationsRegistration(ctx);
    case 'content-guard':
      return contentGuardRegistration(ctx);
    case 'manager':
      return managerRegistration(ctx);
    case 'dashboards':
      return dashboardsRegistration(ctx);
    case 'feeds':
      return feedsRegistration(ctx);
    case 'knowledge-memory':
      return knowledgeRegistration(ctx);
    case 'skills':
      return skillsRegistration(ctx);
    case 'sources':
      return sourcesRegistration(ctx);
    case 'workflows':
      return workflowsRegistration(ctx);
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
  const { secrets, layout, providers, models, persistence, logger } = ctx.deps;
  const attachments = threadAttachmentPortOf(ctx);
  if (!secrets || !layout || !attachments || persistence === undefined || logger === undefined) {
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
        record: (entry) =>
          recordModelCall({ provider: persistence, logger }, ctx.deps.orgId, entry),
      }),
    },
    resolveScope: ctx.liveScope,
  });
}

function decisionRegistration(ctx: WireOrgPackContext) {
  const { secrets, providers, models } = ctx.deps;
  const persistence = ctx.deps.persistence;
  const logger = ctx.deps.logger;
  if (!secrets || persistence === undefined) {
    return undefined;
  }
  const settings = new OrgMemorySettingsStore(persistence);
  const decisionModelId = () => settings.decisionModelId(ctx.deps.orgId);
  const gate = ctx.deps.modelGateFactory?.forOrg(ctx.deps.orgId);
  return registerPack(decisionCapability, {
    ports: {
      decision: new OrgDecisionPort({
        providers,
        models,
        secrets,
        record: (entry) =>
          recordModelCall({ provider: persistence, logger }, ctx.deps.orgId, entry),
        ...(gate === undefined ? {} : { gate }),
        decisionModelId,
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
      onPtyJob: (record) =>
        ctx.deps.terminalSessions?.upsertExternal({
          ...record,
          orgId: record.orgId?.trim() || ctx.deps.orgId,
        }),
      onSessionSpawned: (record) =>
        ctx.deps.terminalSessions?.upsertExternal({
          ...record,
          orgId: record.orgId?.trim() || ctx.deps.orgId,
        }),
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
