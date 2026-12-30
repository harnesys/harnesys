import type { ContentGuardPort } from 'harnesys';

export abstract class ContentGuardFactoryPort {
  abstract forInbound(input: {
    orgId: string;
    threadId?: string;
    agentId?: string;
    triggerId?: string;
  }): Promise<ContentGuardPort | undefined>;
  abstract forInspection(input: { orgId: string }): Promise<ContentGuardPort | undefined>;
}
