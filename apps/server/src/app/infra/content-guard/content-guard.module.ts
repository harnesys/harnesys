import { Module } from '@harnesys/brix';
import { ContentGuardFactoryPort } from '../../domain/content-guard/content-guard-factory.port.ts';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { GuardFindingsPort } from '../../domain/content-guard/guard-findings.port.ts';
import { ContentGuardFactoryAdapter } from './content-guard-factory.adapter.ts';
import { GuardFindingsStore } from './guard-findings.store.ts';
import { OrgContentGuardStore } from './org-content-guard.store.ts';

@Module({
  global: true,
  providers: [
    { provide: ContentGuardPolicyStorePort, useClass: OrgContentGuardStore },
    { provide: ContentGuardFactoryPort, useClass: ContentGuardFactoryAdapter },
    { provide: GuardFindingsPort, useClass: GuardFindingsStore },
  ],
  exports: [ContentGuardPolicyStorePort, ContentGuardFactoryPort, GuardFindingsPort],
})
export class ContentGuardModule {}
