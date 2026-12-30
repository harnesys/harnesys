import type { ContentGuardPort, RunEventStore } from 'harnesys';
import { createContentGuard } from './org-content-guard.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';

export async function targetContentGuard(input: {
  deps: OrgRuntimeDeps;
  events?: RunEventStore;
  threadId: string;
  runId?: string;
  agentId?: string;
  triggerId?: string;
}): Promise<{ contentGuard?: ContentGuardPort }> {
  const { deps } = input;
  if (deps.persistence === undefined || deps.logger === undefined) {
    return {};
  }
  const guard = await createContentGuard({
    deps: {
      orgId: deps.orgId,
      persistence: deps.persistence,
      providers: deps.providers,
      models: deps.models,
      ...(deps.secrets === undefined ? {} : { secrets: deps.secrets }),
      logger: deps.logger,
      ...(deps.modelGateFactory === undefined ? {} : { modelGateFactory: deps.modelGateFactory }),
    },
    ...(input.events === undefined ? {} : { events: input.events }),
    threadId: input.threadId,
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
    scope: {
      threadId: input.threadId,
      ...(input.agentId === undefined ? {} : { agentId: input.agentId }),
      ...(input.triggerId === undefined ? {} : { triggerId: input.triggerId }),
    },
  });
  return guard === undefined ? {} : { contentGuard: guard };
}
