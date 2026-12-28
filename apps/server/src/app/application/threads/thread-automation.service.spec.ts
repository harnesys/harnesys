import { describe, expect, test } from 'bun:test';
import type { TriggerInstanceRow } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { InMemoryTriggers } from '../addons/addons.fakes.ts';
import { ThreadAutomationService } from './thread-automation.service.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function triggerRow(
  id: string,
  target: Record<string, unknown>,
  overrides: Partial<TriggerInstanceRow> = {},
): TriggerInstanceRow {
  return {
    id,
    orgId: ORG,
    addonId: 'harnesys.webhook',
    triggerId: 'webhook.http',
    label: id,
    configJson: '{}',
    instructions: '',
    targetJson: JSON.stringify(target),
    enabled: true,
    once: false,
    archivedAt: null,
    archivedFromEnabled: true,
    createdByUserId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('ThreadAutomationService', () => {
  test('pauseForRemovedThreads disables DB rows, cancels script jobs, and calls TriggerRuntimeSync.stop', async () => {
    const triggers = new InMemoryTriggers();
    await triggers.create(triggerRow('t-1', { kind: 'thread', threadId: 'th-1', agentId: 'a-1' }));
    await triggers.create(
      triggerRow('t-2', { kind: 'thread', threadId: 'th-1', agentId: 'a-1' }, { enabled: false }),
    );
    await triggers.create(triggerRow('t-3', { kind: 'thread', threadId: 'th-2', agentId: 'a-1' }));

    const cancelled: Array<{ orgId: string; instanceId: string }> = [];
    const stopped: Array<{ instanceId: string; orgId: string; addonId: string; reason: string }> =
      [];
    const published: Array<{ orgId: string; kind: string; action: string }> = [];

    const service = new ThreadAutomationService(
      triggers,
      {
        publish: (orgId: string, event: { kind: string; action: string }) => {
          published.push({ orgId, ...event });
        },
      } as never,
      {
        stop: async (instanceId: string, orgId: string, addonId: string, reason: string) => {
          stopped.push({ instanceId, orgId, addonId, reason });
        },
      } as never,
      {
        cancelInstance: (orgId: string, instanceId: string) => {
          cancelled.push({ orgId, instanceId });
        },
      } as never,
    );

    await service.pauseForRemovedThreads(ORG, ['th-1']);

    expect((await triggers.find(ORG, 't-1'))?.enabled).toBe(false);
    expect((await triggers.find(ORG, 't-3'))?.enabled).toBe(true);
    expect(cancelled).toEqual([{ orgId: ORG, instanceId: 't-1' }]);
    expect(stopped).toEqual([
      { instanceId: 't-1', orgId: ORG, addonId: 'harnesys.webhook', reason: 'paused' },
    ]);
    expect(published).toEqual([
      { orgId: ORG, kind: 'harnesys.webhook.webhook.http', action: 'changed' },
    ]);
  });

  test('disableForAgentDeletion pauses own-thread automations and surviving group-thread automations targeting the deleted agent', async () => {
    const triggers = new InMemoryTriggers();
    await triggers.create(
      triggerRow('own-trig', { kind: 'thread', threadId: 'own-1', agentId: 'agent-1' }),
    );
    await triggers.create(
      triggerRow('group-del-agent', { kind: 'thread', threadId: 'group-1', agentId: 'agent-1' }),
    );
    await triggers.create(
      triggerRow('group-other-agent', { kind: 'thread', threadId: 'group-1', agentId: 'agent-2' }),
    );
    await triggers.create(triggerRow('workflow-trig', { kind: 'workflow', workflowId: 'wf-1' }));

    const stopped: string[] = [];
    const cancelled: string[] = [];
    const service = new ThreadAutomationService(
      triggers,
      { publish: () => {} } as never,
      {
        stop: async (instanceId: string) => {
          stopped.push(instanceId);
        },
      } as never,
      {
        cancelInstance: (_orgId: string, instanceId: string) => {
          cancelled.push(instanceId);
        },
      } as never,
    );

    const paused = await service.disableForAgentDeletion(ORG, {
      removedThreadIds: ['own-1'],
      groupThreadIds: ['group-1'],
      deletedAgentId: 'agent-1',
    });

    // DB step must not call runtime stop before transaction commits.
    expect(stopped).toEqual([]);
    expect(cancelled).toEqual([]);
    expect(paused.map((row) => row.id).sort()).toEqual(['group-del-agent', 'own-trig']);
    expect((await triggers.find(ORG, 'own-trig'))?.enabled).toBe(false);
    expect((await triggers.find(ORG, 'group-del-agent'))?.enabled).toBe(false);
    expect((await triggers.find(ORG, 'group-other-agent'))?.enabled).toBe(true);
    expect((await triggers.find(ORG, 'workflow-trig'))?.enabled).toBe(true);

    await service.stopPaused(ORG, paused);
    expect(cancelled.sort()).toEqual(['group-del-agent', 'own-trig']);
    expect(stopped.sort()).toEqual(['group-del-agent', 'own-trig']);
  });
});
