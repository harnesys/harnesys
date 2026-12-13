import type { GuardScreenRequest, GuardScreenResult } from '@harnesys/contracts';

export abstract class ContentGuardPort {
  abstract screen(request: GuardScreenRequest): Promise<GuardScreenResult>;
}
