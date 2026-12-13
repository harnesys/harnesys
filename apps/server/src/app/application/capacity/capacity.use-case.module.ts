import { Module } from '@harnesys/brix';
import { GetCapacityMatrixUseCase } from './get-capacity-matrix.use-case.ts';

@Module({
  providers: [GetCapacityMatrixUseCase],
  exports: [GetCapacityMatrixUseCase],
})
export class CapacityUseCaseModule {}
