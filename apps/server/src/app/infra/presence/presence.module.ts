import { Module } from '@harnesys/brix';
import { PresencePort } from '../../domain/presence/presence.port.ts';
import { ActorModule } from '../actor/actor.module.ts';
import { EventsWatchModule } from '../events-watch/events-watch.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { InMemoryPresenceAdapter } from './in-memory-presence.adapter.ts';

@Module({
  global: true,
  imports: [ActorModule, EventsWatchModule, MachineHomeModule],
  providers: [{ provide: PresencePort, useClass: InMemoryPresenceAdapter }],
  exports: [PresencePort],
})
export class PresenceModule {}
