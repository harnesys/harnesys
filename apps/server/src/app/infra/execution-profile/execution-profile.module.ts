import { Module } from '@harnesys/brix';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { ExecutionProfileAdapter } from './execution-profile.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: ExecutionProfilePort, useClass: ExecutionProfileAdapter }],
  exports: [ExecutionProfilePort],
})
export class ExecutionProfileModule {}
