import { describe, expect, test } from 'bun:test';
import type {
  PermissionRuleRecord,
  PermissionRuleWriteInput,
  ShellRulePatterns,
} from '../../domain/permissions/permission-rule-store.port.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';
import { CreatePermissionRuleUseCase } from './create-permission-rule.use-case.ts';

class RecordingRules extends PermissionRuleStorePort {
  readonly recorded: PermissionRuleWriteInput[] = [];

  override async record(
    _orgId: string,
    input: PermissionRuleWriteInput,
  ): Promise<PermissionRuleRecord> {
    this.recorded.push(input);
    return {
      id: '11111111-1111-4111-8111-111111111111',
      orgId: _orgId,
      agentId: input.agentId ?? null,
      hostId: input.hostId ?? null,
      kind: input.kind,
      pattern: input.pattern,
      action: input.action ?? null,
      effect: input.effect,
      decidedBy: input.decidedBy ?? null,
      createdAt: '2026-12-27T00:00:00.000Z',
    };
  }

  override async list(): Promise<PermissionRuleRecord[]> {
    return [];
  }

  override async revoke(): Promise<boolean> {
    return false;
  }

  override async hasOperation(): Promise<boolean> {
    return false;
  }

  override async shellPatterns(): Promise<ShellRulePatterns> {
    return { allow: [], deny: [] };
  }
}

describe('CreatePermissionRuleUseCase', () => {
  test('defaults fs-path rules without an action to read', async () => {
    const rules = new RecordingRules();
    const useCase = new CreatePermissionRuleUseCase(rules);
    await useCase.execute({
      orgId: 'org-1',
      body: {
        kind: 'fs-path',
        pattern: '/Users/me/Projects/**',
        effect: 'allow',
      },
    });
    expect(rules.recorded).toEqual([
      {
        kind: 'fs-path',
        pattern: '/Users/me/Projects/**',
        effect: 'allow',
        action: 'read',
      },
    ]);
  });

  test('keeps an explicit edit action and drops action from shell rules', async () => {
    const rules = new RecordingRules();
    const useCase = new CreatePermissionRuleUseCase(rules);
    await useCase.execute({
      orgId: 'org-1',
      body: {
        kind: 'fs-path',
        pattern: '/Users/me/Projects/**',
        action: 'edit',
        effect: 'deny',
        hostId: '22222222-2222-4222-8222-222222222222',
      },
    });
    await useCase.execute({
      orgId: 'org-1',
      body: {
        kind: 'shell-cmd',
        pattern: 'git *',
        action: 'read',
        effect: 'deny',
      },
    });
    expect(rules.recorded).toEqual([
      {
        kind: 'fs-path',
        pattern: '/Users/me/Projects/**',
        effect: 'deny',
        action: 'edit',
        hostId: '22222222-2222-4222-8222-222222222222',
      },
      {
        kind: 'shell-cmd',
        pattern: 'git *',
        effect: 'deny',
      },
    ]);
  });
});
