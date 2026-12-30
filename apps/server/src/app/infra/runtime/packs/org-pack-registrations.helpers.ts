import type { HostEngineEntry } from 'harnesys';
import {
  browserToolsRoot,
  knowledgeMemoryCapability,
  managedAgentBrowserInstall,
  pinMemoryCapability,
  registerPack,
  semanticMemoryCapability,
  threadsCapability,
  webCapability,
} from 'harnesys';
import { StudioEmbeddings } from '../../../domain/knowledge/embeddings.ts';
import { resolveProviderApiKey } from '../../../domain/secret/provider-api-key.ts';
import { pinnedEmbeddingRefOf } from '../../memory/pinned-embedding-ref.ts';
import { ThreadSearchAdapter } from '../../thread/thread-search.adapter.ts';
import { recordModelCall } from '../../usage/record-model-call.ts';
import { getHostToolScope } from '../host-tool-scope.ts';
import { netHostGateOf } from './net-host-gate.ts';
import { OrgEpisodicPort } from './org-episodic.port.ts';
import { OrgKnowledgePort } from './org-knowledge.port.ts';
import type { WireOrgPackContext } from './org-pack-registrations.ts';
import { OrgPinPort } from './org-pin.port.ts';
import { OrgSemanticPort } from './org-semantic.port.ts';
import { OrgThreadAttachmentPort } from './org-thread-attachment.port.ts';
import { OrgThreadFileLinkPort } from './org-thread-file-link.port.ts';
import { OrgThreadsPort } from './org-threads.port.ts';

function auditResultOf(denied: boolean | undefined, ok: boolean): 'ok' | 'denied' | 'failed' {
  if (denied === true) {
    return 'denied';
  }
  return ok ? 'ok' : 'failed';
}

export function webRegistration(ctx: WireOrgPackContext) {
  const engines =
    ctx.engineSnapshot !== undefined
      ? (): HostEngineEntry[] => ctx.engineSnapshot ?? []
      : undefined;
  const browserLogin = ctx.deps.browserLogin;
  const orgSettings = ctx.deps.orgSettings;
  const scope = () => getHostToolScope();
  const orgIdOf = () => scope()?.orgId ?? ctx.deps.orgId;
  const agentIdOf = () => scope()?.agentId ?? '_';
  const hardenedPorts =
    browserLogin === undefined
      ? {}
      : {
          credentialResolver: (credentialId: string) =>
            browserLogin.resolve.resolve({
              orgId: orgIdOf(),
              agentId: agentIdOf(),
              credentialId,
            }),
          credentialGet: (credentialId: string) =>
            browserLogin.resolve.get({
              orgId: orgIdOf(),
              agentId: agentIdOf(),
              credentialId,
            }),
          credentialStatus: (credentialId: string) =>
            browserLogin.resolve.status({
              orgId: orgIdOf(),
              agentId: agentIdOf(),
              credentialId,
            }),
          credentialList: () =>
            browserLogin.resolve.listGranted({
              orgId: orgIdOf(),
              agentId: agentIdOf(),
            }),
          egressProxy: (input: {
            scopeKey: string;
            credentialId: string;
            hosts: readonly string[];
          }) => browserLogin.egress.start({ orgId: orgIdOf(), ...input }),
          loginResult: (input: { credentialId: string; ok: boolean; targetOrigin: string }) =>
            browserLogin.loginResult({
              orgId: orgIdOf(),
              credentialId: input.credentialId,
              ok: input.ok,
              targetOrigin: input.targetOrigin,
            }),
          loginAttempts: {
            start: (input: { credentialId: string; kind: 'challenge' | 'manual' }) =>
              browserLogin.attempts.start({
                orgId: orgIdOf(),
                credentialId: input.credentialId,
                kind: input.kind,
                runId: null,
                threadId: scope()?.threadId ?? null,
              }),
            takeInput: (attemptId: string) => browserLogin.attempts.takeInput(orgIdOf(), attemptId),
            complete: (attemptId: string) => browserLogin.attempts.complete(orgIdOf(), attemptId),
          },
          audit: (entry: {
            orgId: string;
            threadId: string;
            credentialId: string;
            targetOrigin: string;
            ok: boolean;
            denied?: boolean;
            attemptId?: string;
          }) => {
            void browserLogin.audit
              .append(entry.orgId, {
                id: crypto.randomUUID(),
                at: new Date().toISOString(),
                actorKind: 'system',
                actorId: `browser-login:${entry.credentialId}`,
                viaNodeId: null,
                action: 'browser.login',
                resource: `${entry.credentialId}/${entry.targetOrigin}`,
                result: auditResultOf(entry.denied, entry.ok),
              })
              .catch(() => {});
          },
        };
  return registerPack(webCapability, {
    ports: {
      ...(engines !== undefined ? { engines } : {}),
      ...(orgSettings !== undefined
        ? {
            orgDefaultEngine: () => orgSettings.get(ctx.deps.orgId).browser.defaultEngine,
            orgSearchDefaults: () => orgSettings.get(ctx.deps.orgId).webSearch,
          }
        : {}),
      agentBrowserBin: () => {
        const home = ctx.deps.layout?.home();
        if (home === undefined) {
          return null;
        }
        return managedAgentBrowserInstall(browserToolsRoot(home))?.path ?? null;
      },
      ...(ctx.deps.permissionRules === undefined
        ? {}
        : {
            netHost: netHostGateOf(
              ctx.deps.permissionRules,
              ctx.deps.orgId,
              () => scope()?.agentId,
            ),
          }),
      ...hardenedPorts,
    },
    resolveScope: ctx.stubScope,
  });
}

export function memoryRegistration(packName: string, ctx: WireOrgPackContext) {
  const persistence = ctx.deps.persistence;
  if (!persistence) {
    return undefined;
  }
  if (packName === 'pin-memory') {
    return registerPack(pinMemoryCapability, {
      ports: { pin: new OrgPinPort(persistence) },
      resolveScope: ctx.liveScope,
    });
  }
  return semanticRegistration(ctx);
}

function semanticRegistration(ctx: WireOrgPackContext) {
  const { secrets, persistence, logger } = ctx.deps;
  if (!persistence) {
    return undefined;
  }
  const embeddings = new StudioEmbeddings({
    providers: ctx.deps.providers,
    models: ctx.deps.models,
    orgId: ctx.deps.orgId,
    record: (entry) => recordModelCall({ provider: persistence, logger }, ctx.deps.orgId, entry),
    purpose: 'memory.embed',
    modelRefProvider: () =>
      pinnedEmbeddingRefOf(persistence, ctx.deps.orgId, ctx.deps.providers, ctx.deps.models),
    ...(secrets
      ? {
          resolveApiKey: (provider: { id: string; apiKey: string | null }) =>
            resolveProviderApiKey(secrets, ctx.deps.orgId, provider.id, provider.apiKey),
        }
      : {}),
  });
  return registerPack(semanticMemoryCapability, {
    ports: { semantic: new OrgSemanticPort(persistence, embeddings) },
    resolveScope: ctx.liveScope,
  });
}

export function threadsRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.threads || !ctx.deps.threadMembers || !ctx.deps.actors) {
    return undefined;
  }
  const persistence = ctx.deps.persistence;
  return registerPack(threadsCapability, {
    ports: {
      threads: new OrgThreadsPort({
        threads: ctx.deps.threads,
        threadMembers: ctx.deps.threadMembers,
        actors: ctx.deps.actors,
        agents: ctx.deps.agents,
        ...(ctx.deps.events ? { events: ctx.deps.events } : {}),
        ...(persistence
          ? {
              search: new ThreadSearchAdapter(persistence),
              episodic: new OrgEpisodicPort(persistence),
            }
          : {}),
        ...(ctx.deps.manager ? { tail: ctx.deps.manager.tail } : {}),
        ...(ctx.deps.executor ? { executor: ctx.deps.executor } : {}),
        ...(ctx.deps.threadMembership ? { membership: ctx.deps.threadMembership } : {}),
        ...(ctx.deps.threadAuthoring ? { authoring: ctx.deps.threadAuthoring } : {}),
      }),
    },
    resolveScope: ctx.liveScope,
  });
}
export function knowledgeRegistration(ctx: WireOrgPackContext) {
  if (!ctx.deps.knowledge || !ctx.deps.sources) {
    return undefined;
  }
  return registerPack(knowledgeMemoryCapability, {
    ports: {
      knowledge: new OrgKnowledgePort({
        orgId: ctx.deps.orgId,
        search: ctx.deps.knowledge.search,
        store: ctx.deps.knowledge.store,
        sources: ctx.deps.sources,
        resolveScope: ctx.liveScope,
        ...(ctx.deps.sourcesPack?.paths === undefined ? {} : { paths: ctx.deps.sourcesPack.paths }),
      }),
    },
    resolveScope: ctx.liveScope,
  });
}

export function threadAttachmentPortOf(
  ctx: WireOrgPackContext,
): OrgThreadAttachmentPort | undefined {
  const { threads, layout, persistence } = ctx.deps;
  if (!threads || !layout || !persistence) {
    return undefined;
  }
  return new OrgThreadAttachmentPort({ threads, layout, persistence });
}

export function threadFileLinkPortOf(ctx: WireOrgPackContext): OrgThreadFileLinkPort | undefined {
  const { threads, layout, sources, sourceLocation, machineConfig } = ctx.deps;
  if (!threads || !layout || !sources || !sourceLocation || !machineConfig) {
    return undefined;
  }
  return new OrgThreadFileLinkPort({
    threads,
    layout,
    sources,
    sourceLocation,
    machineConfig,
    ...(ctx.deps.sourcesPack?.paths === undefined ? {} : { paths: ctx.deps.sourcesPack.paths }),
  });
}
