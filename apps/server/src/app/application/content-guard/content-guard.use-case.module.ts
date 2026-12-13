import { Module } from '@harnesys/brix';
import {
  GetContentGuardStatusUseCase,
  UpdateContentGuardUseCase,
} from './content-guard.use-cases.ts';
import {
  ClearGuardFindingsUseCase,
  ListGuardFindingsUseCase,
  ListGuardReleasesUseCase,
  ReleaseGuardFindingUseCase,
  RevokeGuardFindingUseCase,
  RevokeGuardReleaseUseCase,
} from './guard-findings.use-cases.ts';

@Module({
  providers: [
    GetContentGuardStatusUseCase,
    UpdateContentGuardUseCase,
    ListGuardFindingsUseCase,
    ClearGuardFindingsUseCase,
    ReleaseGuardFindingUseCase,
    RevokeGuardFindingUseCase,
    ListGuardReleasesUseCase,
    RevokeGuardReleaseUseCase,
  ],
  exports: [
    GetContentGuardStatusUseCase,
    UpdateContentGuardUseCase,
    ListGuardFindingsUseCase,
    ClearGuardFindingsUseCase,
    ReleaseGuardFindingUseCase,
    RevokeGuardFindingUseCase,
    ListGuardReleasesUseCase,
    RevokeGuardReleaseUseCase,
  ],
})
export class ContentGuardUseCaseModule {}
