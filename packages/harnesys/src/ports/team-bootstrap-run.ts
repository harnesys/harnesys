import type { TeamBootstrapResult } from '@harnesys/contracts';

export type TeamBootstrapRunClaim =
  | { status: 'claimed' }
  | { status: 'stored'; result: TeamBootstrapResult };

export abstract class TeamBootstrapRunPort {
  abstract claim(
    orgId: string,
    idempotencyKey: string,
    now: string,
  ): Promise<TeamBootstrapRunClaim>;
  abstract complete(
    orgId: string,
    idempotencyKey: string,
    result: TeamBootstrapResult,
    now: string,
  ): Promise<void>;
}
