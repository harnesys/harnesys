import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { GuardScopeContext } from '@harnesys/contracts';
import type { ContentGuardPort } from 'harnesys';
import { ContentGuardFactoryPort } from '../../domain/content-guard/content-guard-factory.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { createContentGuard } from '../runtime/org-content-guard.ts';

@Injectable()
export class ContentGuardFactoryAdapter extends ContentGuardFactoryPort {
  constructor(
    private readonly persistence: PersistenceProvider,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('content-guard');
  }

  private readonly logger: Logger;

  forInbound(input: {
    orgId: string;
    threadId?: string;
    agentId?: string;
    triggerId?: string;
  }): Promise<ContentGuardPort | undefined> {
    return createContentGuard({
      deps: {
        orgId: input.orgId,
        persistence: this.persistence,
        providers: this.providers,
        models: this.models,
        secrets: this.secrets,
        logger: this.logger,
      },
      threadId: input.threadId ?? '',
      scope: {
        ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
        ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
        ...(input.triggerId === undefined ? {} : { triggerId: input.triggerId }),
      },
    });
  }

  forInspection(input: {
    orgId: string;
    scope?: GuardScopeContext;
  }): Promise<ContentGuardPort | undefined> {
    return this.forInbound({ orgId: input.orgId, ...(input.scope ?? {}) });
  }
}
