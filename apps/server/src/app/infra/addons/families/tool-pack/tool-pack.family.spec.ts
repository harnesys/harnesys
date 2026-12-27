import { describe, expect, test } from 'bun:test';
import type { ToolDescriptor, ToolPackDescriptor } from '@harnesys/sdk';
import type { ToolDefinition } from 'harnesys';
import type {
  AddonCallOptions,
  ToolCallParams,
  ToolCallResult,
} from '../../../../domain/addons/ports/addon-call.port.ts';
import { AddonContentRegistry } from '../content/content.family.ts';
import { FakeAddonCallPort, FakeLogger, FakePackRegistry, OWNER } from '../testing/fakes.ts';
import { ToolPackFamilyModule } from './tool-pack.family.ts';

class ResultCallPort extends FakeAddonCallPort {
  result: ToolCallResult = { output: { ok: true } };
  override async callTool(
    _orgId: string,
    _addonId: string,
    _params: ToolCallParams,
    _opts?: AddonCallOptions,
  ): Promise<ToolCallResult> {
    return this.result;
  }
}

function registerTool(tool: ToolDescriptor): {
  calls: ResultCallPort;
  tool: ToolDefinition;
} {
  const packs = new FakePackRegistry();
  const calls = new ResultCallPort();
  const moduleInstance = new ToolPackFamilyModule(
    packs,
    calls,
    new AddonContentRegistry(),
    new FakeLogger(),
  );
  const descriptor: ToolPackDescriptor = {
    name: 'demo',
    title: 'Demo',
    description: 'Demo tools',
    tools: [tool],
  };
  moduleInstance.register(OWNER, descriptor);
  const registration = packs.find('acme.test.demo');
  if (registration === undefined) {
    throw new Error('pack was not registered');
  }
  const created = registration.pack.create({
    ports: {},
    spec: {},
    scope: { orgId: OWNER.orgId, agentId: 'agent-1', sourceIds: [], threadId: 'thread-1' },
  });
  const built = created.tools?.[0];
  if (built === undefined) {
    throw new Error('tool was not built');
  }
  return { calls, tool: built };
}

const PING_TOOL: ToolDescriptor = {
  name: 'ping',
  description: 'Ping',
  inputSchema: { type: 'object', properties: {} },
  outputSchema: {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
    additionalProperties: false,
  },
  effect: 'write',
  idempotent: true,
  timeoutSec: 30,
};

describe('ToolPackFamilyModule tool descriptors', () => {
  test('maps idempotent, effect, outputSchema and timeout onto the host tool', async () => {
    const harness = registerTool(PING_TOOL);
    expect(harness.tool.name).toBe('demo_ping');
    expect(harness.tool.sideEffect).toBe('write');
    expect(harness.tool.idempotent).toBe(true);
    expect(harness.tool.outputSchema).toBeDefined();
    await expect(harness.tool.execute({}, {} as never)).resolves.toEqual({
      output: { ok: true },
    });
  });

  test('rejects an output that violates outputSchema with invalid_response', async () => {
    const harness = registerTool(PING_TOOL);
    harness.calls.result = { output: { ok: 'not-a-boolean' } };
    await expect(harness.tool.execute({}, {} as never)).rejects.toMatchObject({
      reason: 'invalid_response',
    });
  });

  test('enforces maxResultKb and the 256 KiB default cap', async () => {
    const explicit = registerTool({
      ...PING_TOOL,
      outputSchema: undefined,
      maxResultKb: 1,
    });
    explicit.calls.result = { output: { blob: 'x'.repeat(2048) } };
    await expect(explicit.tool.execute({}, {} as never)).rejects.toMatchObject({
      reason: 'invalid_response',
      message: expect.stringContaining('result exceeds 1 KiB'),
    });

    const fallback = registerTool({ ...PING_TOOL, outputSchema: undefined });
    fallback.calls.result = { output: { blob: 'x'.repeat(257 * 1024) } };
    await expect(fallback.tool.execute({}, {} as never)).rejects.toMatchObject({
      reason: 'invalid_response',
      message: expect.stringContaining('result exceeds 256 KiB'),
    });
  });
});
