import { Module } from '@harnesys/brix';
import { TeamBootstrapRunPort } from '../../domain/teams/team-bootstrap-run.port.ts';
import { TeamBootstrapRunStore } from './team-bootstrap-run.store.ts';

@Module({
  global: true,
  providers: [{ provide: TeamBootstrapRunPort, useClass: TeamBootstrapRunStore }],
  exports: [TeamBootstrapRunPort],
})
export class TeamsInfraModule {}
