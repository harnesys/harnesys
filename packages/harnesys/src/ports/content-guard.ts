import type { GuardInspection, GuardScreenRequest, GuardScreenResult } from '@harnesys/contracts';

export interface GuardInspectRequest {
  text: string;
  tool?: string;
  target?: string;
}

export abstract class ContentGuardPort {
  abstract screen(request: GuardScreenRequest): Promise<GuardScreenResult>;
  abstract inspect(request: GuardInspectRequest): Promise<GuardInspection>;
}
