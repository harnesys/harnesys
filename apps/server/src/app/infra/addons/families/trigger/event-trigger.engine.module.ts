import { Injectable, Module } from '@harnesys/brix';
import type { FireTriggerInput } from '../../../../application/addons/triggers/fire-trigger.use-case.ts';
import { FireTriggerUseCase } from '../../../../application/addons/triggers/fire-trigger.use-case.ts';
import { SourceWatchModule } from '../../../source/source-watch.module.ts';
import { EventSubscriptionFirePort } from './event-fire.port.ts';
import { EventTriggerEngine } from './event-trigger.engine.ts';

@Injectable()
export class EventSubscriptionFireAdapter extends EventSubscriptionFirePort {
  constructor(private readonly fires: FireTriggerUseCase) {
    super();
  }

  override fire(input: FireTriggerInput): Promise<unknown> {
    return this.fires.execute(input);
  }
}

@Module({
  global: true,
  imports: [SourceWatchModule],
  providers: [
    EventTriggerEngine,
    { provide: EventSubscriptionFirePort, useClass: EventSubscriptionFireAdapter },
  ],
  exports: [EventTriggerEngine],
})
export class EventTriggerEngineModule {}
