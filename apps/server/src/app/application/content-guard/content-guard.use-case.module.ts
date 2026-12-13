import { Module } from '@harnesys/brix';
import {
  GetContentGuardStatusUseCase,
  UpdateContentGuardUseCase,
} from './content-guard.use-cases.ts';
import {
  ClearGuardFindingsUseCase,
  ListGuardFindingsUseCase,
  ReleaseGuardFindingUseCase,
  RevokeGuardFindingUseCase,
} from './guard-findings.use-cases.ts';

@Module({
  providers: [
    GetContentGuardStatusUseCase,
    UpdateContentGuardUseCase,
    ListGuardFindingsUseCase,
    ClearGuardFindingsUseCase,
    ReleaseGuardFindingUseCase,
    RevokeGuardFindingUseCase,
  ],
  exports: [
    GetContentGuardStatusUseCase,
    UpdateContentGuardUseCase,
    ListGuardFindingsUseCase,
    ClearGuardFindingsUseCase,
    ReleaseGuardFindingUseCase,
    RevokeGuardFindingUseCase,
  ],
})
export class ContentGuardUseCaseModule {}
