import { Injectable } from '@harnesys/brix';
import type { EscalationEventKind } from '@harnesys/contracts';
import {
  EscalationSubjectProviderPort,
  EscalationSubjectsPort,
} from '../../domain/escalation/escalation.port.ts';

@Injectable()
export class EscalationSubjectRegistryAdapter extends EscalationSubjectsPort {
  private readonly providers: Map<EscalationEventKind, EscalationSubjectProviderPort>;

  constructor(providers: readonly EscalationSubjectProviderPort[]) {
    super();
    this.providers = new Map(providers.map((provider) => [provider.event, provider]));
  }

  forEvent(event: EscalationEventKind): EscalationSubjectProviderPort {
    const provider = this.providers.get(event);
    if (provider === undefined) {
      throw new Error(`no escalation subject provider registered for ${event}`);
    }
    return provider;
  }
}
