import { Injectable } from '@harnesys/brix';
import type {
  ClearGuardFindingsResponse,
  GuardFindingsQuery,
  ListGuardFindingsResponse,
  ListGuardReleasesResponse,
  ReleaseGuardFindingResponse,
  RevokeGuardReleaseResponse,
} from '@harnesys/contracts';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import { GuardFindingNotFoundException } from '../../domain/content-guard/guard-findings.error.ts';
import { GuardFindingsPort } from '../../domain/content-guard/guard-findings.port.ts';

@Injectable()
export class ListGuardFindingsUseCase {
  constructor(private readonly findings: GuardFindingsPort) {}

  execute(orgId: string, query: GuardFindingsQuery): Promise<ListGuardFindingsResponse> {
    return this.findings.list(orgId, {
      ...(query.seam === undefined ? {} : { seam: query.seam }),
      ...(query.action === undefined ? {} : { action: query.action }),
      ...(query.label === undefined ? {} : { label: query.label }),
      limit: query.limit,
    });
  }
}

@Injectable()
export class ClearGuardFindingsUseCase {
  constructor(private readonly findings: GuardFindingsPort) {}

  async execute(orgId: string): Promise<ClearGuardFindingsResponse> {
    return { deleted: await this.findings.clear(orgId) };
  }
}

@Injectable()
export class ReleaseGuardFindingUseCase {
  constructor(private readonly findings: GuardFindingsPort) {}

  async execute(input: {
    orgId: string;
    findingId: string;
    releasedBy?: string;
  }): Promise<ReleaseGuardFindingResponse> {
    const finding = await this.findings.release(input.orgId, input.findingId, input.releasedBy);
    if (finding === undefined) {
      throw new GuardFindingNotFoundException(`finding ${input.findingId} not found`);
    }
    return { finding };
  }
}

@Injectable()
export class RevokeGuardFindingUseCase {
  constructor(private readonly findings: GuardFindingsPort) {}

  async execute(orgId: string, findingId: string): Promise<ReleaseGuardFindingResponse> {
    const finding = await this.findings.revoke(orgId, findingId);
    if (finding === undefined) {
      throw new GuardFindingNotFoundException(`finding ${findingId} not found`);
    }
    return { finding };
  }
}

@Injectable()
export class ListGuardReleasesUseCase {
  constructor(
    private readonly findings: GuardFindingsPort,
    private readonly policy: ContentGuardPolicyStorePort,
  ) {}

  async execute(orgId: string): Promise<ListGuardReleasesResponse> {
    const policy = await this.policy.policy(orgId);
    const activeSince = new Date(
      Date.now() - policy.releaseDays * 24 * 60 * 60 * 1000,
    ).toISOString();
    return { releases: await this.findings.listReleases(orgId, activeSince) };
  }
}

@Injectable()
export class RevokeGuardReleaseUseCase {
  constructor(private readonly findings: GuardFindingsPort) {}

  async execute(orgId: string, contentHash: string): Promise<RevokeGuardReleaseResponse> {
    return { revoked: await this.findings.revokeRelease(orgId, contentHash) };
  }
}
