import { Module } from '@harnesys/brix';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { ActorDirectoryAdapter } from '../org-sqlite/actor-directory.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: ActorDirectoryPort, useClass: ActorDirectoryAdapter }],
  exports: [ActorDirectoryPort],
})
export class ActorModule {}
