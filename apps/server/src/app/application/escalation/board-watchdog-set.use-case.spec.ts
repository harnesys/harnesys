import { describe, expect, test } from 'bun:test';
import { BusinessRuleException, ForbiddenException } from '@harnesys/brix';
import { EscalationStatusSetOverlap } from '../../domain/escalation/escalation.error.ts';
import { SetBoardWatchdogUseCase } from './board-watchdog-set.use-case.ts';

const _NOW = '2026-12-03T12:00:00.000Z';

function policyServiceStub(input: {
  created?: (body: { boardId: string | null; departmentId: string | null; event: string }) => void;
  existing?: { id: string; event: string; departmentId: string | null; boardId?: string | null };
  update?: (input: { policyId: string }) => void;
}) {
  return {
    create: async (_orgId: string, body: Record<string, unknown>) => {
      input.created?.(
        body as { boardId: string | null; departmentId: string | null; event: string },
      );
      return { id: 'policy-new', ...body } as never;
    },
    update: async (_orgId: string, policyId: string) => {
      input.update?.({ policyId });
      return { id: policyId } as never;
    },
    requirePolicy: async () => input.existing ?? null,
    list: async () => [],
  } as never;
}

function body(overrides: Record<string, unknown> = {}) {
  return {
    statuses: ['blocked'],
    enabled: true,
    steps: [
      {
        afterMinutes: 240,
        target: { kind: 'org-role', role: 'owner' },
        action: { kind: 'notify' },
      },
    ],
    ...overrides,
  } as never;
}

function boardStub(statusKeys: string[] = ['todo', 'doing', 'blocked', 'done']) {
  return {
    findById: async (_orgId: string, boardId: string) => ({
      id: boardId,
      statuses: statusKeys.map((key) => ({ key })),
    }),
  } as never;
}

describe('SetBoardWatchdogUseCase', () => {
  test('creates a board-scope status_aged policy through the validated policy service path', async () => {
    const created: { boardId: string | null; departmentId: string | null; event: string }[] = [];
    const useCase = new SetBoardWatchdogUseCase(
      policyServiceStub({ created: (body) => created.push(body) }),
      boardStub(),
    );
    const summary = await useCase.execute({
      orgId: 'org-1',
      boardId: 'board-1',
      actorAgentId: 'agent-1',
      body: body(),
    });
    expect(summary).toMatchObject({ id: 'policy-new' });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      boardId: 'board-1',
      departmentId: null,
      event: 'issue.status_aged',
    });
  });

  test('rejects a status key that is not a column on the board and lists the unknown keys', async () => {
    const useCase = new SetBoardWatchdogUseCase(policyServiceStub({}), boardStub());
    await expect(
      useCase.execute({
        orgId: 'org-1',
        boardId: 'board-1',
        actorAgentId: 'agent-1',
        body: body({ statuses: ['blocked', 'blokced'] }),
      }),
    ).rejects.toThrow(
      'Unknown board status on board-1: blokced; available statuses: todo, doing, blocked, done',
    );
  });

  test('accepts a watchdog whose statuses all exist on the board', async () => {
    const created: { boardId: string | null; departmentId: string | null; event: string }[] = [];
    const useCase = new SetBoardWatchdogUseCase(
      policyServiceStub({ created: (body) => created.push(body) }),
      boardStub(),
    );
    const summary = await useCase.execute({
      orgId: 'org-1',
      boardId: 'board-1',
      actorAgentId: 'agent-1',
      body: body({ statuses: ['doing', 'blocked'] }),
    });
    expect(summary).toMatchObject({ id: 'policy-new' });
    expect(created).toHaveLength(1);
  });

  test('surfaces the shared scope-overlap rejection instead of a duplicated validation', async () => {
    const overlapping = {
      create: async () => {
        throw new EscalationStatusSetOverlap(
          'Status blocked is watched by both "a" and "b" in the same board scope; status sets within one scope must not overlap',
          { scopeKind: 'board', statusKey: 'blocked', policyIds: ['a', 'b'] },
        );
      },
      update: async () => null,
      requirePolicy: async () => null,
      list: async () => [],
    } as never;
    const useCase = new SetBoardWatchdogUseCase(overlapping, boardStub());
    await expect(
      useCase.execute({
        orgId: 'org-1',
        boardId: 'board-1',
        actorAgentId: 'agent-1',
        body: body(),
      }),
    ).rejects.toBeInstanceOf(EscalationStatusSetOverlap);
  });

  test('updates only the status_aged policy of its own board', async () => {
    const updated: string[] = [];
    const useCase = new SetBoardWatchdogUseCase(
      policyServiceStub({
        existing: {
          id: 'policy-1',
          event: 'issue.status_aged',
          departmentId: null,
          boardId: 'board-1',
        },
        update: (input) => updated.push(input.policyId),
      }),
      boardStub(),
    );
    const summary = await useCase.execute({
      orgId: 'org-1',
      boardId: 'board-1',
      actorAgentId: 'agent-1',
      policyId: 'policy-1',
      body: body(),
    });
    expect(summary).toMatchObject({ id: 'policy-1' });
    expect(updated).toEqual(['policy-1']);
  });

  test('refuses to edit a policy that belongs to another board or event', async () => {
    const useCase = new SetBoardWatchdogUseCase(
      policyServiceStub({
        existing: { id: 'policy-org', event: 'issue.status_aged', departmentId: null },
      }),
      boardStub(),
    );
    await expect(
      useCase.execute({
        orgId: 'org-1',
        boardId: 'board-1',
        actorAgentId: 'agent-1',
        policyId: 'policy-org',
        body: body(),
      }),
    ).rejects.toBeInstanceOf(BusinessRuleException);
  });

  test('a person principal without desk.write is refused', async () => {
    const useCase = new SetBoardWatchdogUseCase(policyServiceStub({}), boardStub());
    await expect(
      useCase.execute({
        orgId: 'org-1',
        boardId: 'board-1',
        principal: {
          kind: 'user',
          orgId: 'org-1',
          userId: 'user-1',
          capabilities: [],
        } as never,
        body: body(),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
