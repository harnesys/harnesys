import type { AgentPrimaryModel } from '@harnesys/contracts';
import type { ProviderPublic } from '@harnesys/studio-shared';
import type { AgentGraph } from 'harnesys';
import { primaryModelRefOfGraph } from 'harnesys/domain';

export function primaryModelOfGraph(graph: AgentGraph): AgentPrimaryModel | null {
  const ref = primaryModelRefOfGraph(graph);
  return ref === undefined
    ? null
    : {
        provider: ref.provider,
        model: ref.model,
        ...(ref.effort === undefined ? {} : { effort: ref.effort }),
      };
}

export function primaryModelIdOf(
  model: AgentPrimaryModel | null | undefined,
  providers: ProviderPublic[],
): string | null {
  if (!model) {
    return null;
  }
  const provider = providers.find((item) => item.name === model.provider);
  return provider?.models.find((item) => item.name === model.model)?.id ?? null;
}
