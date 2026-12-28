import { Injectable } from '@harnesys/brix';
import type { TriggerInstanceRow } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';
import { TriggerRuntimeSync } from '../addons/triggers/trigger-runtime-sync.ts';
import { TriggerScriptJobService } from '../addons/triggers/trigger-script-job.service.ts';
import { triggerInstanceAgentId, triggerInstanceThreadId } from './trigger-thread-binding.ts';

export interface PauseForAgentDeletionInput {
  readonly removedThreadIds: readonly string[];
  readonly groupThreadIds: readonly string[];
  readonly deletedAgentId: string;
}

@Injectable()
export class ThreadAutomationService {
  constructor(
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly events: AutomationEventsPort,
    private readonly runtime: TriggerRuntimeSync,
    private readonly scriptJobs: TriggerScriptJobService,
  ) {}

  async activeForThread(orgId: string, threadId: string): Promise<TriggerInstanceRow[]> {
    return (await this.triggers.list(orgId)).filter(
      (instance) => instance.enabled && triggerInstanceThreadId(instance) === threadId,
    );
  }

  /**
   * Disables automations bound to removed threads in the database and then
   * cancels in-flight script jobs and stops their addon runtimes outside any
   * DB transaction.
   */
  async pauseForRemovedThreads(orgId: string, threadIds: readonly string[]): Promise<void> {
    const paused = await this.disableForRemovedThreads(orgId, threadIds);
    await this.stopPaused(orgId, paused);
  }

  /**
   * DB-only step for callers executing inside an org transaction. Callers MUST
   * pass the returned instances to `stopPaused()` after the transaction commits
   * so SQLite write locks are never held across IPC.
   */
  async disableForRemovedThreads(
    orgId: string,
    threadIds: readonly string[],
  ): Promise<TriggerInstanceRow[]> {
    if (threadIds.length === 0) {
      return [];
    }
    const targets = new Set(threadIds);
    return await this.disableMatching(orgId, (instance) =>
      targets.has(triggerInstanceThreadId(instance) ?? ''),
    );
  }

  /**
   * DB-only step for agent deletion: disables enabled automations bound to the
   * agent's removed own threads AND enabled automations targeting the deleted
   * agent inside surviving group threads (or any surviving thread).
   */
  async disableForAgentDeletion(
    orgId: string,
    input: PauseForAgentDeletionInput,
  ): Promise<TriggerInstanceRow[]> {
    const removedTargets = new Set(input.removedThreadIds);
    return await this.disableMatching(orgId, (instance) => {
      const threadId = triggerInstanceThreadId(instance);
      if (threadId !== undefined && removedTargets.has(threadId)) {
        return true;
      }
      return triggerInstanceAgentId(instance) === input.deletedAgentId;
    });
  }

  /**
   * Cancels in-flight trigger script jobs, stops addon runtimes, and emits
   * change events for trigger instances that were already disabled in the DB.
   * Must be invoked outside/after any database transaction.
   */
  async stopPaused(orgId: string, paused: readonly TriggerInstanceRow[]): Promise<void> {
    for (const instance of paused) {
      this.scriptJobs.cancelInstance(orgId, instance.id);
      await this.runtime.stop(instance.id, orgId, instance.addonId, 'paused');
      this.events.publish(orgId, {
        kind: `${instance.addonId}.${instance.triggerId}`,
        action: 'changed',
      });
    }
  }

  private async disableMatching(
    orgId: string,
    predicate: (instance: TriggerInstanceRow) => boolean,
  ): Promise<TriggerInstanceRow[]> {
    const paused: TriggerInstanceRow[] = [];
    for (const instance of await this.triggers.list(orgId)) {
      if (!instance.enabled || !predicate(instance)) {
        continue;
      }
      await this.triggers.update(orgId, instance.id, { enabled: false });
      paused.push(instance);
    }
    return paused;
  }
}
