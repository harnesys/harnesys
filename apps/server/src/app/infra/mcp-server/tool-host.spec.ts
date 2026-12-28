import { describe, expect, test } from 'bun:test';
import {
  AskUserInterrupt,
  PermissionGrantsPort,
  type SkillDocument,
  type SkillRegistry,
  type SkillSummary,
  tool,
} from 'harnesys';
import type { McpTokenPrincipal } from './scoped-token.ts';
import {
  createOrgMcpToolHost,
  InMemoryMcpToolHost,
  type McpAuditEvent,
  type McpOrgToolScope,
} from './tool-host.ts';

const principal: McpTokenPrincipal = {
  tokenId: 'tok-1',
  orgId: 'org-1',
  agentId: 'agent-1',
  label: null,
  scopes: {},
};

function echoTool(counter?: { calls: number }) {
  return tool('echo', {
    description: 'Echo text',
    input: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    sideEffect: 'read',
    execute: (input) => {
      if (counter !== undefined) {
        counter.calls += 1;
      }
      return { echoed: (input as { text: string }).text };
    },
  });
}

function writeTool() {
  return tool('write_file', {
    description: 'Write text',
    input: { type: 'object', properties: { text: { type: 'string' } } },
    sideEffect: 'write',
    execute: () => 'written',
  });
}

class FakeSkills implements SkillRegistry {
  constructor(readonly documents: Record<string, SkillDocument>) {}
  list(): SkillSummary[] {
    return Object.values(this.documents).map((doc) => ({
      name: doc.name,
      description: doc.description,
      ...(doc.whenToUse === undefined ? {} : { whenToUse: doc.whenToUse }),
      origin: 'org',
    }));
  }
  load(id: string): unknown {
    const doc = this.documents[id];
    if (doc === undefined) {
      throw new Error(`unknown skill: ${id}`);
    }
    return doc;
  }
  loadFile(id: string, relPath: string) {
    if (id !== 'guide' || relPath !== 'notes.md') {
      throw new Error(`unknown skill file: ${id}/${relPath}`);
    }
    return { path: relPath, content: '# notes' };
  }
  reload(): void {}
}

class FixedGrants extends PermissionGrantsPort {
  constructor(private readonly allowed: boolean) {
    super();
  }
  granted(): Promise<boolean> {
    return Promise.resolve(this.allowed);
  }
}

const guideDocument: SkillDocument = {
  name: 'guide',
  description: 'How to do things',
  whenToUse: 'Whenever lost',
  instructions: 'Follow the guide.',
  files: ['notes.md'],
};

describe('McpToolHost', () => {
  test('lists tools/skills and executes through runSingleToolCall with structured results', async () => {
    const audit: McpAuditEvent[] = [];
    const skills = new FakeSkills({ guide: guideDocument });
    const host = new InMemoryMcpToolHost({
      tools: [echoTool()],
      skills,
      audit: (event) => {
        audit.push(event);
      },
    });
    const tools = await host.listTools(principal);
    expect(tools.map((entry) => entry.name)).toEqual(['echo']);
    expect(tools[0]?.inputSchema).toMatchObject({ type: 'object' });
    expect(tools[0]?.annotations?.readOnlyHint).toBe(true);

    const result = await host.callTool(principal, 'echo', { text: 'hello' });
    expect(result).toEqual({ result: { echoed: 'hello' }, isError: false });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      orgId: 'org-1',
      tokenId: 'tok-1',
      action: 'tool.call',
      resource: 'echo',
      result: 'ok',
    });

    const listedSkills = await host.listSkills(principal);
    expect(listedSkills).toEqual([
      {
        id: 'guide',
        name: 'guide',
        description: 'How to do things',
        whenToUse: 'Whenever lost',
        origin: 'org',
      },
    ]);
    const skill = await host.readSkill(principal, 'guide');
    expect(skill?.content).toContain('Follow the guide.');
    expect(skill?.mimeType).toBe('text/markdown');
    const file = await host.readSkill(principal, 'guide', 'notes.md');
    expect(file).toEqual({
      id: 'guide',
      path: 'notes.md',
      content: '# notes',
      mimeType: 'text/markdown',
    });
    expect(await host.readSkill(principal, 'missing')).toBeNull();
    expect(audit.some((entry) => entry.action === 'skill.read' && entry.result === 'ok')).toBe(
      true,
    );
  });

  test('enforces deny, interactive ask, and permission grants without bypassing policy', async () => {
    const counter = { calls: 0 };
    const deniedHost = new InMemoryMcpToolHost({
      tools: [echoTool(counter)],
      permissions: { 'tool:echo': 'deny' },
    });
    const denied = await deniedHost.callTool(principal, 'echo', { text: 'hi' });
    expect(denied.isError).toBe(true);
    expect(String(denied.result)).toContain('permission denied');
    expect(counter.calls).toBe(0);

    const audit: McpAuditEvent[] = [];
    const askHost = new InMemoryMcpToolHost({
      tools: [writeTool()],
      permissions: {},
      audit: (event) => {
        audit.push(event);
      },
    });
    const asked = await askHost.callTool(principal, 'write_file', { text: 'hi' });
    expect(asked.isError).toBe(true);
    expect(String(asked.result)).toContain('interactive approval');
    expect(audit[0]?.result).toBe('denied');

    const grantedHost = new InMemoryMcpToolHost({
      tools: [writeTool()],
      permissions: {},
      permissionGrants: new FixedGrants(true),
    });
    const granted = await grantedHost.callTool(principal, 'write_file', { text: 'hi' });
    expect(granted).toEqual({ result: 'written', isError: false });

    const unknown = await deniedHost.callTool(principal, 'nope', {});
    expect(unknown.isError).toBe(true);
    expect(String(unknown.result)).toContain('not available');
  });

  test('routes interactive asks and permission gates through MCP elicitation', async () => {
    const write = writeTool();
    const askUser = tool('ask_user', {
      description: 'Ask the human',
      input: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: { type: 'string' }, label: { type: 'string' } },
              required: ['id', 'label'],
            },
          },
        },
        required: ['prompt'],
      },
      sideEffect: 'read',
      interactive: true,
      execute: (_input, ctx) => {
        if (ctx.resume !== undefined) {
          return (ctx.resume as { text?: string }).text ?? 'answered';
        }
        throw new AskUserInterrupt({ prompt: 'Pick one', source: 'ask_user' });
      },
    });
    const host = new InMemoryMcpToolHost({ tools: [write, askUser], permissions: {} });
    const prompts: Array<Record<string, unknown>> = [];
    const writeResult = await host.callTool(principal, 'write_file', { text: 'hi' }, undefined, {
      elicit: async (request) => {
        prompts.push(request.requestedSchema as Record<string, unknown>);
        return { action: 'accept', content: { approved: true } };
      },
    });
    expect(writeResult).toEqual({ result: 'written', isError: false });
    expect(prompts[0]).toMatchObject({
      properties: { approved: { type: 'boolean' } },
    });

    const askResult = await host.callTool(
      principal,
      'ask_user',
      {
        prompt: 'Choose a color',
        options: [{ id: 'red', label: 'Red' }],
      },
      undefined,
      {
        elicit: async (request) => {
          prompts.push(request.requestedSchema as Record<string, unknown>);
          return { action: 'accept', content: { answer: 'red' } };
        },
      },
    );
    expect(askResult).toEqual({ result: 'red', isError: false });

    const denied = await host.callTool(principal, 'write_file', { text: 'hi' }, undefined, {
      elicit: async () => ({ action: 'decline' }),
    });
    expect(denied.isError).toBe(true);
    expect(String(denied.result)).toContain('denied by user');
  });

  test('hides deferred tools unless the MCP token allowlist names them', async () => {
    const scope: McpOrgToolScope = {
      registry: new Map([
        ['echo', echoTool()],
        ['write_file', writeTool()],
      ]),
      cwd: '/tmp/org',
      permissions: {},
      exposure: { echo: 'deferred', write_file: 'direct' },
    };
    const host = createOrgMcpToolHost({ resolveScopeTools: async () => scope });
    expect((await host.listTools(principal)).map((tool) => tool.name)).toEqual(['write_file']);
    const hidden = await host.callTool(principal, 'echo', { text: 'hidden' });
    expect(hidden.isError).toBe(true);
    expect(String(hidden.result)).toContain('deferred');

    const allowed = { ...principal, scopes: { allowTools: ['echo'] } };
    expect((await host.listTools(allowed)).map((tool) => tool.name)).toContain('echo');
    expect(await host.callTool(allowed, 'echo', { text: 'visible' })).toEqual({
      result: { echoed: 'visible' },
      isError: false,
    });
  });

  test('resolves org scope via callback port and audits scope failures', async () => {
    const seen: McpTokenPrincipal[] = [];
    const scope: McpOrgToolScope = {
      registry: new Map([['echo', echoTool()]]),
      cwd: '/tmp/org',
      permissions: {},
    };
    const host = createOrgMcpToolHost({
      resolveScopeTools: async (token) => {
        seen.push(token);
        return token.agentId === 'agent-1' ? scope : null;
      },
    });
    const ok = await host.callTool(principal, 'echo', { text: 'yo' });
    expect(ok).toEqual({ result: { echoed: 'yo' }, isError: false });
    expect(seen).toHaveLength(1);

    const unavailable = await host.callTool({ ...principal, agentId: 'ghost' }, 'echo', {});
    expect(unavailable.isError).toBe(true);
    expect(String(unavailable.result)).toContain('scope is unavailable');
    expect(await host.listSkills({ ...principal, agentId: 'ghost' })).toEqual([]);
  });
});
