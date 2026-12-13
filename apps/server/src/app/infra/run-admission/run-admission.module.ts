import { Module } from '@harnesys/brix';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import { RunAdmissionAdapter } from './run-admission.adapter.ts';

@Module({
  global: true,
  providers: [{ provide: RunAdmissionPort, useClass: RunAdmissionAdapter }],
  exports: [RunAdmissionPort],
})
export class RunAdmissionModule {}
