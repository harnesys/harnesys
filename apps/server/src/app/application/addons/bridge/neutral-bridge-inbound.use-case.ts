import { Inject, Injectable, Logger } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { connectorOrigin, shouldEchoUser } from '../../../domain/addons/origin.ts';
import {
  type AddonCallOptions,
  AddonCallPort,
} from '../../../domain/addons/ports/addon-call.port.ts';
import type { AddonTransportBindingRow } from '../../../domain/addons/ports/transport-binding-repository.port.ts';
import { AddonTransportBindingRepositoryPort } from '../../../domain/addons/ports/transport-binding-repository.port.ts';
import { AddonTransportSessionRepositoryPort } from '../../../domain/addons/ports/transport-session-repository.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ContentGuardFactoryPort } from '../../../domain/content-guard/content-guard-factory.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentMembersOf } from '../../../domain/thread/thread-roster.ts';
import { CreateThreadUseCase } from '../../threads/create-thread.use-case.ts';
import { loadThreadRoster } from '../../threads/thread-roster.helpers.ts';
import { UploadThreadAttachmentUseCase } from '../../threads/upload-thread-attachment.use-case.ts';
import { type RunDispatchOutcome, RunDispatchPort } from '../run-dispatch.port.ts';
import {
  type BridgeInboundOutcome,
  BridgeInboundPort,
  type BridgeInboundRequest,
} from './bridge-inbound.port.ts';

const GUARD_BLOCKED_NOTICE =
  'This message was withheld by the content guard: it looks like an instruction aimed at the assistant.';
const NO_AGENT_NOTICE =
  'No agent is available in this workspace yet, so the message cannot be delivered.';
const NO_THREAD_AGENT_NOTICE =
  'This conversation is not bound to an agent yet; add an agent in thread settings in the app, then retry.';
const DISPATCH_OUTCOME: Record<RunDispatchOutcome, BridgeInboundOutcome> = {
  fired: 'dispatched',
  queued: 'dispatched',
  suppressed: 'skipped',
  busy: 'busy',
  failed: 'failed',
};

@Injectable()
export class NeutralBridgeInboundUseCase extends BridgeInboundPort {
  private readonly logger: Logger;

  constructor(
    private readonly bindings: AddonTransportBindingRepositoryPort,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly createThread: CreateThreadUseCase,
    private readonly dispatch: RunDispatchPort,
    private readonly calls: AddonCallPort,
    private readonly outbound: AddonTransportSessionRepositoryPort,
    private readonly uploads: UploadThreadAttachmentUseCase,
    private readonly contentGuard: ContentGuardFactoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('addons-bridge-inbound');
  }

  override async execute(request: BridgeInboundRequest): Promise<BridgeInboundOutcome> {
    if (await this.isSelfEcho(request)) {
      return 'echo_suppressed';
    }
    const channel = request.message.channel;
    const binding = await this.bindings.find(
      request.orgId,
      request.addonId,
      request.transportProvider,
      channel,
    );
    if (binding !== null && (await this.threads.findById(request.orgId, binding.threadId))) {
      return await this.dispatchToThread(request, binding);
    }
    if (binding !== null) {
      await this.bindings.remove(
        request.orgId,
        request.addonId,
        request.transportProvider,
        channel,
      );
    }
    return await this.bindAndDispatch(request);
  }

  override async recordOutbound(
    orgId: string,
    addonId: string,
    messageId: string | undefined,
  ): Promise<void> {
    if (messageId === undefined) {
      return;
    }
    await this.outbound.rememberOutbound(orgId, addonId, messageId);
  }

  private async blockedByGuard(
    request: BridgeInboundRequest,
    scope: { threadId?: string; agentId?: string },
  ): Promise<boolean> {
    const guard = await this.contentGuard.forInbound({
      orgId: request.orgId,
      ...(scope.threadId === undefined ? {} : { threadId: scope.threadId }),
      ...(scope.agentId === undefined ? {} : { agentId: scope.agentId }),
    });
    if (guard === undefined) {
      return false;
    }
    const result = await guard.screen({
      seam: 'external_event',
      text: request.message.text,
      origin: request.transportProvider,
    });
    return result.action === 'block';
  }

  private async isSelfEcho(request: BridgeInboundRequest): Promise<boolean> {
    const replyTo = request.message.replyTo;
    if (replyTo === undefined) {
      return false;
    }
    const isSelf = await this.outbound.isOutbound(request.orgId, request.addonId, replyTo);
    // Domain echo contract: self-originated messages are never mirrored into the thread.
    const origin = isSelf ? connectorOrigin(request.addonId) : 'external';
    return !shouldEchoUser(origin, request.addonId);
  }

  private async dispatchToThread(
    request: BridgeInboundRequest,
    binding: AddonTransportBindingRow,
  ): Promise<BridgeInboundOutcome> {
    const thread = await this.threads.findById(request.orgId, binding.threadId);
    if (thread === undefined) {
      return 'skipped';
    }
    const roster = await loadThreadRoster(
      { members: this.threadMembers, actors: this.actors },
      request.orgId,
      thread.id,
    );
    const agentId = agentMembersOf(roster)[0]?.agentId;
    if (
      await this.blockedByGuard(request, {
        threadId: thread.id,
        ...(agentId === undefined ? {} : { agentId }),
      })
    ) {
      await this.autoReply(request, GUARD_BLOCKED_NOTICE);
      return 'blocked';
    }
    if (agentId === undefined) {
      await this.autoReply(request, NO_THREAD_AGENT_NOTICE);
      return 'auto_replied';
    }
    const attachmentIds = await this.uploadAttachments(request, binding.threadId);
    const { outcome } = await this.dispatch.dispatch({
      orgId: request.orgId,
      threadId: binding.threadId,
      agentId,
      text: request.message.text,
      origin: connectorOrigin(request.addonId),
      correlationId: request.correlationId,
      ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
    });
    this.logDispatch(request, binding.threadId, outcome);
    return DISPATCH_OUTCOME[outcome];
  }

  private async bindAndDispatch(request: BridgeInboundRequest): Promise<BridgeInboundOutcome> {
    const agent = (await this.agents.list(request.orgId))
      .filter((entry) => entry.status === 'active')
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (await this.blockedByGuard(request, agent === undefined ? {} : { agentId: agent.id })) {
      await this.autoReply(request, GUARD_BLOCKED_NOTICE);
      return 'blocked';
    }
    if (agent === undefined) {
      await this.autoReply(request, NO_AGENT_NOTICE);
      return 'auto_replied';
    }
    const thread = await this.createThread.execute({
      orgId: request.orgId,
      body: {
        agentId: agent.id,
        kind: 'chat',
        title: `${request.transportProvider} · ${request.message.channel}`,
      },
    });
    await this.bindings.add({
      orgId: request.orgId,
      addonId: request.addonId,
      provider: request.transportProvider,
      externalChatId: request.message.channel,
      threadId: thread.id,
      createdAt: new Date().toISOString(),
    });
    const attachmentIds = await this.uploadAttachments(request, thread.id);
    const { outcome } = await this.dispatch.dispatch({
      orgId: request.orgId,
      threadId: thread.id,
      agentId: agent.id,
      text: request.message.text,
      origin: connectorOrigin(request.addonId),
      correlationId: request.correlationId,
      ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
    });
    this.logDispatch(request, thread.id, outcome);
    return DISPATCH_OUTCOME[outcome];
  }

  private async uploadAttachments(
    request: BridgeInboundRequest,
    threadId: string,
  ): Promise<string[]> {
    const attachments = request.attachments ?? [];
    const ids: string[] = [];
    for (const attachment of attachments) {
      const uploaded = await this.uploads.execute({
        orgId: request.orgId,
        threadId,
        name: attachment.name,
        mediaType: attachment.mediaType,
        bytes: attachment.bytes,
      });
      ids.push(uploaded.id);
    }
    return ids;
  }

  private async autoReply(request: BridgeInboundRequest, text: string): Promise<void> {
    const opts: AddonCallOptions = { timeoutMs: null };
    const sent = await this.calls.transportSend(
      request.orgId,
      request.addonId,
      { channel: request.message.channel, text },
      opts,
    );
    await this.recordOutbound(request.orgId, request.addonId, sent.messageId);
  }

  private logDispatch(
    request: BridgeInboundRequest,
    threadId: string,
    outcome: RunDispatchOutcome,
  ): void {
    this.logger.info(
      {
        orgId: request.orgId,
        addonId: request.addonId,
        provider: request.transportProvider,
        channel: request.message.channel,
        threadId,
        outcome,
      },
      'bridge inbound dispatched',
    );
  }
}
