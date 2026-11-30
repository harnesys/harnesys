import { Module } from '@harnesys/brix';
import { RunHostDoctorUseCase } from './run-host-doctor.use-case.ts';

@Module({
  providers: [RunHostDoctorUseCase],
  exports: [RunHostDoctorUseCase],
})
export class HostDoctorUseCaseModule {}
