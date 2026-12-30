import { Module } from '@harnesys/brix';
import { ContentGuardAdminPort } from 'harnesys';
import { ContentGuardFactoryPort } from '../../domain/content-guard/content-guard-factory.port.ts';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { GuardFindingsPort } from '../../domain/content-guard/guard-findings.port.ts';
import { ContentGuardAdminAdapter } from './content-guard-admin.adapter.ts';
import { ContentGuardFactoryAdapter } from './content-guard-factory.adapter.ts';
import { GuardFindingsStore } from './guard-findings.store.ts';
import { OrgContentGuardStore } from './org-content-guard.store.ts';

@Module({
  global: true,
  providers: [
    { provide: ContentGuardPolicyStorePort, useClass: OrgContentGuardStore },
    { provide: ContentGuardFactoryPort, useClass: ContentGuardFactoryAdapter },
    { provide: GuardFindingsPort, useClass: GuardFindingsStore },
    { provide: ContentGuardAdminPort, useClass: ContentGuardAdminAdapter },
  ],
  exports: [
    ContentGuardPolicyStorePort,
    ContentGuardFactoryPort,
    GuardFindingsPort,
    ContentGuardAdminPort,
  ],
})
export class ContentGuardModule {}
