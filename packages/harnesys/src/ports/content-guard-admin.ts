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

export abstract class ContentGuardAdminPort {
  abstract status(orgId: string): Promise<ContentGuardStatus>;

  abstract update(orgId: string, policy: GuardPolicy): Promise<ContentGuardStatus>;

  abstract trustPath(orgId: string, path: string): Promise<ContentGuardStatus>;

  abstract scan(
    orgId: string,
    body: GuardScanBody,
    scope?: GuardScopeContext,
  ): Promise<GuardInspection>;

  abstract listFindings(
    orgId: string,
    query: GuardFindingsQuery,
  ): Promise<ListGuardFindingsResponse>;

  abstract clearFindings(orgId: string): Promise<ClearGuardFindingsResponse>;

  abstract releaseFinding(input: {
    orgId: string;
    findingId: string;
    releasedBy?: string;
  }): Promise<ReleaseGuardFindingResponse>;

  abstract revokeFinding(orgId: string, findingId: string): Promise<ReleaseGuardFindingResponse>;

  abstract listReleases(orgId: string): Promise<ListGuardReleasesResponse>;

  abstract revokeRelease(orgId: string, contentHash: string): Promise<RevokeGuardReleaseResponse>;
}
