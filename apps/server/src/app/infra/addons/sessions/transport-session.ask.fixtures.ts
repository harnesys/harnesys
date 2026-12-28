import { TransportActorResolver } from '../../../application/actors/transport-actor.resolver.ts';
import {
  MemoryApprovalEvents,
  MemoryApprovalStore,
  silentLogger,
} from '../../../application/approvals/approval-fakes.ts';
import type { NotificationTargetHarness } from '../../../application/notifications/notification-target.fixture.ts';
import { notificationTargetHarness } from '../../../application/notifications/notification-target.fixture.ts';
import {
  buildUseCase,
  StubExecutor,
} from '../../../application/threads/respond-run.use-case.fakes.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { AddonCallOptions } from '../../../domain/addons/ports/addon-call.port.ts';
import { AddonCallPort } from '../../../domain/addons/ports/addon-call.port.ts';
import { AddonTransportSessionRepositoryPort } from '../../../domain/addons/ports/transport-session-repository.port.ts';
import type {
  TransportSessionPatch,
  TransportSessionRow,
} from '../../../domain/addons/transport-session.ts';
import type { ActingActor, ApprovalRecord } from '../../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../../domain/approval/approval-authority.port.ts';
import type { ApprovalEligibilitySnapshot } from '../../../domain/approval/approval-eligibility.ts';
import { PublicUrlsPort } from '../../../domain/apps/ports/public-urls.port.ts';
import type {
  ConsumedIdentityLinkCode,
  ConsumeIdentityLinkCodeInput,
  IdentityLinkRecord,
  IssueIdentityLinkCodeInput,
  LinkIdentityInput,
} from '../../../domain/identity/identity-link.port.ts';
import { IdentityLinkRepository } from '../../../domain/identity/identity-link.port.ts';
import { AddonTransportRegistry } from '../families/transport/transport.family.ts';
import { TransportSessionAsk } from './transport-session.ask.ts';
import { TransportSessionDrafts } from './transport-session.drafts.ts';

export const ORG = 'org-1';
export const ADDON = 'addon-1';
export const THREAD = 'thread-1';
export const RUN = 'run-1';
export const NOW = '2026-12-03T00:00:00.000Z';

export class RecordingCalls extends AddonCallPort {
  readonly sent: Array<{ channel: string; text: string }> = [];

  override callTool(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override callRoute(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override triggerStart(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override triggerStop(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override triggerAction(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override jobRun(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override workerStart(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override workerStop(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override hookDeliver(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override sourceRequest(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override notificationDeliver(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
  override async transportTyping(): Promise<void> {}
  override async transportEdit(): Promise<void> {}

  override async transportSend(
    _orgId: string,
    _addonId: string,
    params: { channel: string; text: string },
    _opts?: AddonCallOptions,
  ): Promise<{ messageId?: string }> {
    this.sent.push({ channel: params.channel, text: params.text });
    return { messageId: 'out-1' };
  }
}

export class ParkedSessions extends AddonTransportSessionRepositoryPort {
  readonly remembered: string[] = [];
  readonly patches: TransportSessionPatch[] = [];

  override async findParked(): Promise<TransportSessionRow> {
    return row();
  }
  override async find(): Promise<null> {
    return null;
  }
  override async removeAddon(): Promise<void> {}
  override async open(): Promise<void> {}
  override async listOpen(): Promise<[]> {
    return [];
  }
  override async patch(
    _orgId: string,
    _threadId: string,
    _runId: string,
    _addonId: string,
    patch: TransportSessionPatch,
  ): Promise<void> {
    this.patches.push(patch);
  }
  override async rememberOutbound(
    _orgId: string,
    _addonId: string,
    messageId: string,
  ): Promise<void> {
    this.remembered.push(messageId);
  }
  override async isOutbound(): Promise<boolean> {
    return false;
  }
}

export class FixedUrls extends PublicUrlsPort {
  baseUrl(): string {
    return 'https://app.test';
  }
  redirectUri(): string {
    return '';
  }
  webhookUrl(): string {
    return '';
  }
  launchPageUrl(): string {
    return '';
  }
  callbackPath(): string {
    return '';
  }
}

export function row(): TransportSessionRow {
  return {
    orgId: ORG,
    addonId: ADDON,
    provider: 'telegram',
    externalChatId: 'chat-1',
    threadId: THREAD,
    runId: RUN,
    draft: '',
    lastSeq: 0,
    messageId: null,
    status: 'parked',
    askId: 'int-1',
    askOptionsJson: JSON.stringify(['approve', 'deny']),
    createdAt: NOW,
    updatedAt: NOW,
  };
}

class NoLinks extends IdentityLinkRepository {
  async link(_input: LinkIdentityInput): Promise<IdentityLinkRecord> {
    throw new Error('not used');
  }
  async findByIdentity(): Promise<IdentityLinkRecord | null> {
    return null;
  }
  async findForUser(): Promise<IdentityLinkRecord | null> {
    return null;
  }
  async listByUser(): Promise<IdentityLinkRecord[]> {
    return [];
  }
  async unlink(): Promise<void> {}
  async issueCode(_input: IssueIdentityLinkCodeInput): Promise<void> {}
  async consumeCode(
    _input: ConsumeIdentityLinkCodeInput,
  ): Promise<ConsumedIdentityLinkCode | null> {
    return null;
  }
}

class AllowAnyPerson extends ApprovalAuthorityPort {
  constructor(private readonly actors: ActorDirectoryPort) {
    super();
  }

  async snapshot(): Promise<ApprovalEligibilitySnapshot> {
    return {
      actors: [],
      actorById: new Map(),
      agents: new Map(),
      departments: [],
      departmentMembers: [],
      agentActorIdByAgentId: new Map(),
      userActorIdByUserId: new Map(),
      orgUpdateActorIds: new Set(),
      deskWriteActorIds: new Set(),
    };
  }

  async canDecide(): Promise<boolean> {
    return true;
  }

  canDecideWith(): boolean {
    return true;
  }

  async eligibleActorIds(): Promise<string[]> {
    return [];
  }

  eligibleActorIdsWith(): string[] {
    return [];
  }

  async actorOf(orgId: string, acting: ActingActor): Promise<ActorRecord | null> {
    return await this.actors.findByRef(orgId, acting.kind, acting.refId);
  }

  async requireDecisionActor(
    orgId: string,
    acting: ActingActor,
    _approval: ApprovalRecord,
  ): Promise<ActorRecord> {
    const actor = await this.actorOf(orgId, acting);
    if (actor === null) {
      throw new Error('approval forbidden');
    }
    return actor;
  }
}

export async function addUser(harness: NotificationTargetHarness, id: string): Promise<string> {
  harness.users.items.set(id, {
    id,
    login: id,
    name: id,
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: NOW,
    updatedAt: NOW,
    isHostAdmin: false,
  });
  harness.memberships.items.push({
    userId: id,
    orgId: ORG,
    capabilities: ['desk.read'],
    updatedAt: NOW,
  });
  const actor = await harness.directory.ensureUserActor(ORG, id);
  if (actor === null) {
    throw new Error('actor missing');
  }
  return actor.id;
}

export function setup() {
  const env = notificationTargetHarness();
  const approvals = new MemoryApprovalStore().seed({
    id: 'approval-1',
    runId: RUN,
    agentId: 'agent-1',
    threadId: THREAD,
    interruptId: 'int-1',
    kind: 'tool',
    question: 'allow?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: null,
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: NOW,
    archivedAt: null,
  });
  const calls = new RecordingCalls();
  const repo = new ParkedSessions();
  return { env, approvals, calls, repo };
}

export function ask(
  env: NotificationTargetHarness,
  approvals: MemoryApprovalStore,
  calls: RecordingCalls,
  repo: ParkedSessions,
): { ask: TransportSessionAsk; executor: StubExecutor } {
  const resolver = new TransportActorResolver(new NoLinks(), env.actors, env.directory);
  const executor = new StubExecutor();
  const respond = buildUseCase(
    approvals,
    new MemoryApprovalEvents(),
    executor,
    undefined,
    new AllowAnyPerson(env.actors),
  );
  const drafts = new TransportSessionDrafts(
    repo,
    calls,
    new AddonTransportRegistry(),
    silentLogger(),
  );
  return {
    ask: new TransportSessionAsk(
      drafts,
      repo,
      calls,
      approvals,
      respond,
      resolver,
      new FixedUrls(),
      silentLogger(),
    ),
    executor,
  };
}
