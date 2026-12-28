import { describe, expect, test } from 'bun:test';
import type { ToolDescriptor, ToolPackDescriptor } from '@harnesys/sdk';
import { defaultGateForTool, type ToolDefinition } from 'harnesys';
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
  lastParams: ToolCallParams | null = null;
  override async callTool(
    _orgId: string,
    _addonId: string,
    params: ToolCallParams,
    _opts?: AddonCallOptions,
  ): Promise<ToolCallResult> {
    this.lastParams = params;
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

  test('derives per-action operationsFor, sideEffectFor, and file-access gate from operations metadata', async () => {
    const harness = registerTool({
      name: 'excel',
      description: 'Read or write Excel workbooks',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['read', 'write'] },
          path: { type: 'string' },
        },
        required: ['action', 'path'],
      },
      effect: 'write',
      operations: {
        read: ['fs.read'],
        write: ['fs.write'],
      },
      pathField: 'path',
    });

    expect(harness.tool.operations).toEqual(['fs.read', 'fs.write']);
    expect(harness.tool.operationsFor?.({ action: 'read', path: 'a.xlsx' })).toEqual(['fs.read']);
    expect(harness.tool.operationsFor?.({ action: 'write', path: 'a.xlsx' })).toEqual(['fs.write']);
    expect(harness.tool.operationsFor?.({ action: 'unknown', path: 'a.xlsx' })).toEqual([
      'fs.read',
      'fs.write',
    ]);

    expect(harness.tool.sideEffectFor?.({ action: 'read', path: 'a.xlsx' })).toBe('read');
    expect(harness.tool.sideEffectFor?.({ action: 'write', path: 'a.xlsx' })).toBe('write');

    expect(defaultGateForTool(harness.tool, { action: 'read', path: 'a.xlsx' })).toBe('allow');
    expect(defaultGateForTool(harness.tool, { action: 'write', path: 'a.xlsx' })).toBe('ask');

    const observed: Array<{ path: string; action: 'read' | 'edit' }> = [];
    const gateCtx = {
      cwd: '/workspace/project',
      paths: { allow: [], threadDir: '/workspace/thread' },
      fileAccess: (req: { path: string; action: 'read' | 'edit' }) => {
        observed.push(req);
        if (req.path.includes('secret')) {
          return { decision: 'deny' as const, reason: 'blocked path' };
        }
        return req.action === 'edit'
          ? { decision: 'ask' as const }
          : { decision: 'allow' as const };
      },
    };

    expect(await harness.tool.gate?.({ action: 'read', path: 'budget.xlsx' }, gateCtx)).toEqual({
      decision: 'allow',
    });
    expect(await harness.tool.gate?.({ action: 'write', path: 'budget.xlsx' }, gateCtx)).toEqual({
      decision: 'ask',
    });
    expect(
      await harness.tool.gate?.({ action: 'read', path: 'secret/keys.xlsx' }, gateCtx),
    ).toEqual({
      decision: 'deny',
      reason: 'blocked path',
    });
    expect(observed).toEqual([
      { path: '/workspace/project/budget.xlsx', action: 'read' },
      { path: '/workspace/project/budget.xlsx', action: 'edit' },
      { path: '/workspace/project/secret/keys.xlsx', action: 'read' },
    ]);

    // execute resolves relative path against ctx.cwd so gate and FilesHostService align.
    await harness.tool.execute({ action: 'read', path: 'budget.xlsx' }, gateCtx);
    expect(harness.calls.lastParams?.input).toEqual({
      action: 'read',
      path: '/workspace/project/budget.xlsx',
    });
  });
});
