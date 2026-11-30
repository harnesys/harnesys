import { Module } from '@harnesys/brix';
import { ModelProbePort } from '../../domain/model-execution/model-probe.port.ts';
import { SdkModelProbeAdapter } from './sdk-model-probe.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: ModelProbePort, useClass: SdkModelProbeAdapter }],
  exports: [ModelProbePort],
})
export class ProbeModule {}
