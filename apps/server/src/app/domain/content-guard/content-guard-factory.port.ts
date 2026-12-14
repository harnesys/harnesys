import type { ContentGuardPort } from 'harnesys';

export abstract class ContentGuardFactoryPort {
  abstract forInbound(input: {
    orgId: string;
    threadId?: string;
  }): Promise<ContentGuardPort | undefined>;
  abstract forInspection(input: { orgId: string }): Promise<ContentGuardPort | undefined>;
}
