import { describe, expect, test } from 'bun:test';
import type { CreateThreadBody, ThreadPublic } from '@harnesys/contracts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { ThreadCreationService } from '../../application/threads/thread-creation.service.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { ThreadsController } from './threads.controller.ts';

const ORG = 'org-1';
const PRINCIPAL: Principal = {
  kind: 'user',
  userId: 'user-1',
  orgId: ORG,
  capabilities: ['desk.read', 'desk.write'],
};

function controllerWith(createThread: CreateThreadUseCase): ThreadsController {
  const unused = undefined as never;
  return new ThreadsController(
    unused,
    createThread,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
    unused,
  );
}

function rejectingUseCase(): { useCase: CreateThreadUseCase; called: string[] } {
  const called: string[] = [];
  const useCase = Object.create(CreateThreadUseCase.prototype) as CreateThreadUseCase;
  const core = Object.create(ThreadCreationService.prototype) as ThreadCreationService;
  const threads = {
    async findById() {
      called.push('threads.findById');
      return undefined;
    },
  };
  const executor = {
    async events() {
      called.push('executor.events');
      return { listByThread: async () => [] };
    },
  };
  (useCase as unknown as { core: ThreadCreationService }).core = core;
  (useCase as unknown as { threads: unknown }).threads = threads;
  (useCase as unknown as { executor: unknown }).executor = executor;
  return { useCase, called };
}

describe('POST /threads create kinds', () => {
  test('controller rejects kind "workflow" with the internal-kind validation error', async () => {
    const { useCase, called } = rejectingUseCase();
    const controller = controllerWith(useCase);
    let caught: unknown;
    try {
      // Deliberately bypass the public contract type to verify the runtime guard.
      await controller.create(ORG, PRINCIPAL, {
        kind: 'workflow' as unknown as CreateThreadBody['kind'],
        title: 'hidden',
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ThreadValidationException);
    expect((caught as Error).message).toBe(
      'thread kind "workflow" is internal and cannot be created through the threads API',
    );
    expect(called).toEqual([]);
  });

  test('use case rejects kind "workflow" before resolving a fork or creating anything', async () => {
    const { useCase, called } = rejectingUseCase();
    let caught: unknown;
    try {
      await useCase.execute({
        orgId: ORG,
        principal: PRINCIPAL,
        body: {
          kind: 'workflow' as unknown as CreateThreadBody['kind'],
          parentThreadId: crypto.randomUUID(),
          forkAt: '0',
        },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ThreadValidationException);
    expect((caught as Error).message).toBe(
      'thread kind "workflow" is internal and cannot be created through the threads API',
    );
    expect(called).toEqual([]);
  });

  test('public create accepts chat, group, issue and direct bodies in the use case contract', async () => {
    const bodies: CreateThreadBody[] = [
      { kind: 'chat' },
      { kind: 'group' },
      { kind: 'issue', issueId: crypto.randomUUID() },
      { kind: 'direct' },
    ];
    for (const body of bodies) {
      const captured: CreateThreadBody[] = [];
      const useCase = Object.create(CreateThreadUseCase.prototype) as CreateThreadUseCase;
      (useCase as unknown as { core: unknown }).core = {
        async execute(request: { body: CreateThreadBody }) {
          captured.push(request.body);
          return { id: crypto.randomUUID() } as ThreadPublic;
        },
      };
      (useCase as unknown as { threads: unknown }).threads = {};
      (useCase as unknown as { executor: unknown }).executor = {};
      const controller = controllerWith(useCase);
      await controller.create(ORG, PRINCIPAL, body);
      expect(captured).toEqual([body]);
    }
  });
});
