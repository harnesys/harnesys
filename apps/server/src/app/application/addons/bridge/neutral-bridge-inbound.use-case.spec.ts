import { describe, expect, test } from 'bun:test';
import type { AddonTransportBindingRow } from '../../../domain/addons/ports/transport-binding-repository.port.ts';
import { AddonTransportBindingRepositoryPort } from '../../../domain/addons/ports/transport-binding-repository.port.ts';
import { AddonTransportSessionRepositoryPort } from '../../../domain/addons/ports/transport-session-repository.port.ts';
import { ContentGuardFactoryPort } from '../../../domain/content-guard/content-guard-factory.port.ts';
import { MemoryAgents } from '../../threads/agent.fakes.ts';
import { CreateThreadUseCase } from '../../threads/create-thread.use-case.ts';
import { FakeThreads, memoryThread } from '../../threads/thread.fakes.ts';
import {
  addAgentMember,
  MemoryActorStore,
  MemoryThreadMembers,
} from '../../threads/thread-member.fakes.ts';
import { UploadThreadAttachmentUseCase } from '../../threads/upload-thread-attachment.use-case.ts';
import { FakeDispatch, NoopCalls, NullLogger } from '../addons.fakes.ts';
import { NeutralBridgeInboundUseCase } from './neutral-bridge-inbound.use-case.ts';

const BINDING: AddonTransportBindingRow = {
  orgId: 'org1',
  addonId: 'acme.chat',
  provider: 'telegram',
  externalChatId: 'c1',
  threadId: 'thread-1',
  createdAt: '',
};

function build() {
  const dispatch = new FakeDispatch();
  const bindings = Object.create(
    AddonTransportBindingRepositoryPort.prototype,
  ) as AddonTransportBindingRepositoryPort;
  bindings.find = async () => BINDING;
  bindings.remove = async () => {};
  bindings.add = async () => {};

  const threads = new FakeThreads();
  threads.items.set('thread-1', memoryThread({ id: 'thread-1', autoReplyAgentId: null }));
  const threadMembers = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  addAgentMember(threadMembers, actors, 'org1', 'thread-1', 'agent-1');

  const createThread = Object.create(CreateThreadUseCase.prototype) as CreateThreadUseCase;
  const outbound = Object.create(
    AddonTransportSessionRepositoryPort.prototype,
  ) as AddonTransportSessionRepositoryPort;
  outbound.isOutbound = async () => false;
  const uploads = Object.create(
    UploadThreadAttachmentUseCase.prototype,
  ) as UploadThreadAttachmentUseCase;

  const contentGuard = Object.create(ContentGuardFactoryPort.prototype) as ContentGuardFactoryPort;
  contentGuard.forInbound = async () => undefined;

  const useCase = new NeutralBridgeInboundUseCase(
    bindings,
    threads,
    threadMembers,
    actors,
    new MemoryAgents(),
    createThread,
    dispatch,
    new NoopCalls(),
    outbound,
    uploads,
    contentGuard,
    new NullLogger(),
  );
  return { useCase, dispatch };
}

function request() {
  return {
    orgId: 'org1',
    addonId: 'acme.chat',
    transportProvider: 'telegram',
    message: { channel: 'c1', text: 'hello' },
  };
}

describe('NeutralBridgeInboundUseCase', () => {
  test('maps a busy dispatch to the busy outcome', async () => {
    const { useCase, dispatch } = build();
    dispatch.outcome = 'busy';
    expect(await useCase.execute(request())).toBe('busy');
  });

  test('maps a suppressed dispatch to skipped', async () => {
    const { useCase, dispatch } = build();
    dispatch.outcome = 'suppressed';
    expect(await useCase.execute(request())).toBe('skipped');
  });
});
