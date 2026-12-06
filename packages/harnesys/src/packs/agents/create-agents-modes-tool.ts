import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';
import { runGuard } from './run-guard.ts';
import { scopeFor } from './scope-for.ts';

export function createAgentsModesTool(deps: CreateAgentsToolsParams): ToolDefinition {
  return tool('modes_list', {
    group: 'agents',
    description:
      'List the org agent mode presets: { id, name, description }. Pass an id as modeId on an automation target (automation_create/automation_update) to pin the mode every fire runs with; omit modeId to run the agent default. Read-only: modes are edited in the project UI.',
    input: { type: 'object' },
    execute: (_raw, execCtx) =>
      runGuard(async () => {
        const scope = scopeFor(deps, execCtx);
        if (deps.agents.listModes === undefined) {
          return { error: 'mode presets are not available on this host' };
        }
        const items = await deps.agents.listModes(scope);
        return items === null
          ? { error: 'mode presets are not available on this host' }
          : { items };
      }),
  });
}
