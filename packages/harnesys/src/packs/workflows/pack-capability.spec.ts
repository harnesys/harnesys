import { describe, expect, test } from 'bun:test';
import {
  resolveCapabilitySet,
  WORKFLOW_STEP_TOOL_POLICY,
} from '../../application/capability-set.ts';
import { registerPack } from '../../domain/pack.ts';
import { workflowsCapability } from './index.ts';
import { FakePort, SCOPE } from './tools-test-fixtures.ts';

describe('workflows pack capability resolution', () => {
  test('grants template tools with the workflows pack and hides them in workflow steps', () => {
    const registration = registerPack(workflowsCapability, {
      ports: { workflows: new FakePort() },
      resolveScope: () => SCOPE,
    });
    const def = {
      id: 'agent-1',
      prompts: { main: { instructions: '' } },
      packs: { workflows: true, core: true },
      graph: {
        nodes: {
          start: { type: 'core:start' as const },
          end: { type: 'core:end' as const },
        },
        edges: [{ from: 'start', to: 'end' }],
      },
    };
    const universe = {
      registrations: [registration as never],
      baseRegistry: new Map(),
      roster: [],
      makeLoadTools: () => ({
        name: 'load_tools',
        description: 'load tools',
        group: 'core',
        operations: [],
        input: { type: 'object', properties: {} },
        execute: () => 'ok',
      }),
    };
    const granted = resolveCapabilitySet(def, universe);
    expect(granted.registry.has('workflow_templates_list')).toBe(true);
    expect(granted.registry.has('workflow_template_instantiate')).toBe(true);
    const step = resolveCapabilitySet(def, {
      ...universe,
      toolPolicy: WORKFLOW_STEP_TOOL_POLICY,
    });
    expect(step.registry.has('workflow_templates_list')).toBe(false);
    expect(step.registry.has('workflow_template_instantiate')).toBe(false);
  });
});
