import { expect } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { EvalLabToolsPort } from '../../ports/eval-lab-tools.ts';
import { createEvalLabTools } from './create-eval-lab-tools.ts';

export const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-9',
  sourceIds: [],
  threadId: 'thread-1',
};
export const ctx = { cwd: '/tmp', paths: { allow: [] }, agentId: 'agent-9' };

export interface RecordedCall {
  method: string;
  args: unknown[];
}

export function fakePort(
  options: { calls?: RecordedCall[]; result?: (method: string, args: unknown[]) => unknown } = {},
): EvalLabToolsPort {
  const calls = options.calls ?? [];
  return new Proxy(
    {},
    {
      get: (_target, property) => {
        if (typeof property !== 'string') {
          return undefined;
        }
        return async (...args: unknown[]) => {
          calls.push({ method: property, args });
          if (options.result !== undefined) {
            return options.result(property, args);
          }
          return { ok: true, method: property };
        };
      },
    },
  ) as EvalLabToolsPort;
}

export function toolMap(port: EvalLabToolsPort) {
  return new Map(createEvalLabTools(port, () => scope).map((tool) => [tool.name, tool]));
}

export async function forward(
  toolName: string,
  input: Record<string, unknown>,
  method: string,
  forwarded?: Record<string, unknown>,
): Promise<void> {
  const calls: RecordedCall[] = [];
  const tool = toolMap(fakePort({ calls })).get(toolName);
  expect(tool).toBeDefined();
  const result = await tool?.execute(input, ctx);
  expect(result).toEqual({ ok: true, method });
  expect(calls).toEqual([{ method, args: forwarded === undefined ? [scope] : [scope, forwarded] }]);
}
