import { Injectable } from '@harnesys/brix';
import type {
  ClearGuardFindingsResponse,
  ContentGuardStatus,
  GuardFindingsQuery,
  GuardInspection,
  GuardPolicy,
  GuardScanBody,
  GuardScopeContext,
  ListGuardFindingsResponse,
  ListGuardReleasesResponse,
  ReleaseGuardFindingResponse,
  RevokeGuardReleaseResponse,
} from '@harnesys/contracts';
import { ContentGuardAdminPort } from 'harnesys';
import {
  GetContentGuardStatusUseCase,
  InspectContentGuardUseCase,
  TrustGuardPathUseCase,
  UpdateContentGuardUseCase,
} from '../../application/content-guard/content-guard.use-cases.ts';
import {
  ClearGuardFindingsUseCase,
  ListGuardFindingsUseCase,
  ListGuardReleasesUseCase,
  ReleaseGuardFindingUseCase,
  RevokeGuardFindingUseCase,
  RevokeGuardReleaseUseCase,
} from '../../application/content-guard/guard-findings.use-cases.ts';
import { ContentGuardFactoryPort } from '../../domain/content-guard/content-guard-factory.port.ts';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { GuardFindingsPort } from '../../domain/content-guard/guard-findings.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';

@Injectable()
export class ContentGuardAdminAdapter extends ContentGuardAdminPort {
  private readonly statusUseCase: GetContentGuardStatusUseCase;
  private readonly updateUseCase: UpdateContentGuardUseCase;
  private readonly inspectUseCase: InspectContentGuardUseCase;
  private readonly trustPathUseCase: TrustGuardPathUseCase;
  private readonly listFindingsUseCase: ListGuardFindingsUseCase;
  private readonly clearFindingsUseCase: ClearGuardFindingsUseCase;
  private readonly releaseFindingUseCase: ReleaseGuardFindingUseCase;
  private readonly revokeFindingUseCase: RevokeGuardFindingUseCase;
  private readonly listReleasesUseCase: ListGuardReleasesUseCase;
  private readonly revokeReleaseUseCase: RevokeGuardReleaseUseCase;

  constructor(
    store: ContentGuardPolicyStorePort,
    findings: GuardFindingsPort,
    factory: ContentGuardFactoryPort,
    providers: LlmProviderPort,
    models: LlmModelPort,
  ) {
    super();
    this.statusUseCase = new GetContentGuardStatusUseCase(store, providers, models);
    this.updateUseCase = new UpdateContentGuardUseCase(store, this.statusUseCase);
    this.inspectUseCase = new InspectContentGuardUseCase(factory);
    this.trustPathUseCase = new TrustGuardPathUseCase(store, this.statusUseCase);
    this.listFindingsUseCase = new ListGuardFindingsUseCase(findings);
    this.clearFindingsUseCase = new ClearGuardFindingsUseCase(findings);
    this.releaseFindingUseCase = new ReleaseGuardFindingUseCase(findings);
    this.revokeFindingUseCase = new RevokeGuardFindingUseCase(findings);
    this.listReleasesUseCase = new ListGuardReleasesUseCase(findings, store);
    this.revokeReleaseUseCase = new RevokeGuardReleaseUseCase(findings);
  }

  status(orgId: string): Promise<ContentGuardStatus> {
    return this.statusUseCase.execute(orgId);
  }

  update(orgId: string, policy: GuardPolicy): Promise<ContentGuardStatus> {
    return this.updateUseCase.execute(orgId, policy);
  }

  trustPath(orgId: string, path: string): Promise<ContentGuardStatus> {
    return this.trustPathUseCase.execute(orgId, path);
  }

  scan(orgId: string, body: GuardScanBody, scope?: GuardScopeContext): Promise<GuardInspection> {
    return this.inspectUseCase.execute(orgId, body, scope);
  }

  listFindings(orgId: string, query: GuardFindingsQuery): Promise<ListGuardFindingsResponse> {
    return this.listFindingsUseCase.execute(orgId, query);
  }

  clearFindings(orgId: string): Promise<ClearGuardFindingsResponse> {
    return this.clearFindingsUseCase.execute(orgId);
  }

  releaseFinding(input: {
    orgId: string;
    findingId: string;
    releasedBy?: string;
  }): Promise<ReleaseGuardFindingResponse> {
    return this.releaseFindingUseCase.execute(input);
  }

  revokeFinding(orgId: string, findingId: string): Promise<ReleaseGuardFindingResponse> {
    return this.revokeFindingUseCase.execute(orgId, findingId);
  }

  listReleases(orgId: string): Promise<ListGuardReleasesResponse> {
    return this.listReleasesUseCase.execute(orgId);
  }

  revokeRelease(orgId: string, contentHash: string): Promise<RevokeGuardReleaseResponse> {
    return this.revokeReleaseUseCase.execute(orgId, contentHash);
  }
}
