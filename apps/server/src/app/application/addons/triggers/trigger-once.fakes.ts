import type { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import { NoopCalls } from '../addons.fakes.host.ts';
import { NullLogger } from '../addons.fakes.ts';
import { TriggerOnceService } from './trigger-once.service.ts';
import { TriggerRuntimeSync } from './trigger-runtime-sync.ts';

class SilentAutomationEvents extends AutomationEventsPort {
  publish(): void {}
  subscribe(): () => void {
    return () => undefined;
  }
}

export function fakeTriggerOnce(triggers: TriggerInstanceRepositoryPort): TriggerOnceService {
  return new TriggerOnceService(
    triggers,
    new TriggerRuntimeSync(new NoopCalls(), new NullLogger()),
    new SilentAutomationEvents(),
    new NullLogger(),
  );
}
