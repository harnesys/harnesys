import { isForbiddenWorkflowToolName, type ToolDefinition } from 'harnesys';
import { listOrgCatalogTools } from '../../../../application/capabilities/org-pack-catalog.ts';
import type { PackRegistryPort } from '../../../../domain/capabilities/pack-registry.port.ts';
import {
  WorkflowLlmStepError,
  type WorkflowLlmStepRequest,
} from '../../../../domain/workflow/run/workflow-llm.port.ts';

export function toolDefinitionsOf(
  request: WorkflowLlmStepRequest,
  packs: PackRegistryPort,
): { names: string[]; registry: Map<string, ToolDefinition> } {
  const requested = [...new Set(request.tools ?? [])];
  if (requested.length === 0) {
    return { names: [], registry: new Map() };
  }
  const forbidden = requested.filter(isForbiddenWorkflowToolName);
  if (forbidden.length > 0) {
    throw new WorkflowLlmStepError(
      'llm_failed',
      `llm "${request.nodeId}" cannot call workflow-control or interactive tools: ${forbidden.join(', ')}`,
      { nodeId: request.nodeId, tools: forbidden, code: 'tool_not_allowed' },
    );
  }
  const catalog = new Map(listOrgCatalogTools(packs).map((entry) => [entry.name, entry]));
  const missing = requested.filter((name) => !catalog.has(name));
  if (missing.length > 0) {
    throw new WorkflowLlmStepError(
      'llm_failed',
      `llm "${request.nodeId}" references tools that are not available in this organization: ${missing.join(', ')}`,
      { nodeId: request.nodeId, tools: missing, code: 'tool_not_found' },
    );
  }
  const registry = new Map<string, ToolDefinition>();
  for (const name of requested) {
    const definition = catalog.get(name);
    if (definition === undefined) {
      continue;
    }
    registry.set(name, {
      name,
      description: definition.description,
      ...(definition.group === undefined ? {} : { group: definition.group }),
      input: (definition.inputSchema ?? {
        type: 'object',
        properties: {},
        additionalProperties: true,
      }) as never,
      execute: async () => undefined,
    });
  }
  return { names: requested, registry };
}
