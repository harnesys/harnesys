// biome-ignore-all lint/style/noExcessiveLinesPerFile: fake OpenCode fixture and protocol coverage stay together
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HarnessStreamEvent } from 'harnesys';
import { OpencodeDriver } from './opencode-driver.ts';

const FAKE_OPENCODE = `#!/usr/bin/env bun
const fs = require('node:fs');
if (process.argv.includes('auth')) process.exit(0);
const logPath = process.env.TEST_LOG;
const logCall = (obj) => { if (logPath) fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n'); };
const portArgIndex = process.argv.indexOf('--port');
const port = portArgIndex === -1 ? 0 : Number(process.argv[portArgIndex + 1] ?? 0);
const password = process.env.OPENCODE_PASSWORD ?? '';
const expected = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
const controllers = new Set();
let promptCount = 0;
const state = { sessionId: 'sess-1', lastPermission: null, instructions: null, createBodies: [], agentCalls: [], modelCalls: [], permissionPatches: [] };

function send(frame) {
  for (const controller of controllers) {
    try { controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(frame) + '\\n\\n')); } catch {}
  }
}
function later(fn, ms = 10) { setTimeout(fn, ms); }
function authorized(req) { return req.headers.get('authorization') === expected; }
function json(value, status = 200) { return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } }); }

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (!authorized(req)) return new Response('unauthorized', { status: 401 });
    if (url.pathname === '/api/info') return json({ version: 'fake' });
    if (url.pathname === '/api/event') {
      const stream = new ReadableStream({
        start(controller) {
          controllers.add(controller);
          controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","data":{}}\\n\\n'));
        },
        cancel() {},
      });
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
    }
    if (url.pathname === '/api/session' && req.method === 'POST') {
      const body = await req.json();
      if (body.title && String(body.title).includes('fail')) return json({ _tag: 'InvalidRequestError', message: 'nope' }, 400);
      state.createBodies.push(body);
      logCall({ create: body });
      return json({ data: { id: state.sessionId, agent: body.agent, model: body.model } });
    }
    if (url.pathname === '/api/model' && req.method === 'GET') {
      return json({ location: { directory: '/' }, data: [
        { modelID: 'model-a', id: 'model-a', providerID: 'prov', name: 'Model A', enabled: true, variants: [{ id: 'low' }, { id: 'high' }], experimental: { defaultVariant: 'high' } },
        { modelID: 'model-b', id: 'model-b', providerID: 'prov', name: 'Model B', enabled: false, variants: [] },
      ] });
    }
    if (url.pathname === '/api/model/default' && req.method === 'GET') {
      return json({ location: { directory: '/' }, data: { modelID: 'model-a', id: 'model-a', providerID: 'prov' } });
    }
    if (url.pathname.endsWith('/agent') && req.method === 'POST') {
      const body = await req.json();
      state.agentCalls.push(body);
      logCall({ agent: body });
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/session/' + state.sessionId && req.method === 'GET') {
      return json({ data: { id: state.sessionId, agent: 'build' } });
    }
    if (url.pathname === '/api/session/' + state.sessionId && req.method === 'PATCH') {
      const body = await req.json();
      state.permissionPatches.push(body);
      logCall({ patch: body });
      return new Response(null, { status: 204 });
    }
    if (url.pathname.includes('/instructions/entries/') && req.method === 'PUT') {
      const body = await req.json();
      state.instructions = body.value;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/session/' + state.sessionId + '/model' && req.method === 'POST') {
      const body = await req.json();
      state.modelCalls.push(body);
      logCall({ model: body });
      if (body.model && body.model.id === 'bad-model') {
        return json({ _tag: 'InvalidRequestError', message: 'invalid model' }, 400);
      }
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/session/' + state.sessionId + '/prompt' && req.method === 'POST') {
      const body = await req.json();
      promptCount += 1;
      if (body.text === 'ask') {
        later(() => send({ type: 'permission.asked', data: { id: 'per-1', sessionID: state.sessionId, action: 'shell', resources: ['bash'] } }));
      } else if (body.text === 'form') {
        later(() => send({ type: 'form.created', data: { form: { id: 'frm_1', sessionID: 'global', title: 'harnesys is requesting input', metadata: { kind: 'mcp-elicitation', message: 'Choose a color' }, fields: [{ key: 'answer', type: 'string', options: [{ value: 'red', label: 'Red' }] }] } } }));
      } else if (body.text === 'fail') {
        later(() => send({ type: 'session.execution.failed', data: { sessionID: state.sessionId, error: { type: 'rate_limit', message: 'limit hit' } } }));
      } else {
        later(() => {
          send({ type: 'session.reasoning.delta', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', ordinal: 0, delta: 'think' } });
          send({ type: 'session.retry.scheduled', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', attempt: 1, at: Date.now() + 250, error: { type: 'rate_limit', message: 'retry later' } } });
          send({ type: 'session.text.delta', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', ordinal: 0, delta: 'Hello' } });
          send({ type: 'session.tool.input.started', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', id: 'tool-1', name: 'read' } });
          send({ type: 'session.tool.input.delta', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', id: 'tool-1', delta: '{"path":"a"}' } });
          send({ type: 'session.tool.called', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', id: 'tool-1', input: { path: 'a' }, executed: true } });
          send({ type: 'session.tool.success', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', id: 'tool-1', content: [{ type: 'text', text: 'ok' }], executed: true } });
          send({ type: 'session.step.ended', data: { sessionID: state.sessionId, assistantMessageID: 'msg-1', finish: 'stop', cost: 0.01, tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 1, write: 0 } } } });
          send({ type: 'session.execution.succeeded', data: { sessionID: state.sessionId } });
        });
      }
      return json({ data: { id: 'inbox-' + promptCount } });
    }
    const permissionMatch = url.pathname.match(/^\\/api\\/session\\/([^/]+)\\/permission\\/([^/]+)\\/reply$/);
    if (permissionMatch && req.method === 'POST') {
      const body = await req.json();
      state.lastPermission = body;
      logCall({ permission: body });
      later(() => {
        send({ type: 'text-delta-placeholder' });
        send({ type: 'session.text.delta', data: { sessionID: state.sessionId, assistantMessageID: 'msg-2', ordinal: 0, delta: body.decision === 'reject' ? 'Rejected' : 'Approved' } });
        send({ type: 'session.execution.succeeded', data: { sessionID: state.sessionId } });
      });
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/session/global/form/frm_1/reply' && req.method === 'POST') {
      const body = await req.json();
      logCall({ formReply: body });
      later(() => {
        send({ type: 'session.text.delta', data: { sessionID: state.sessionId, assistantMessageID: 'msg-form', ordinal: 0, delta: 'Form answered' } });
        send({ type: 'session.execution.succeeded', data: { sessionID: state.sessionId } });
      });
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/api/session/' + state.sessionId + '/interrupt' && req.method === 'POST') {
      later(() => send({ type: 'session.execution.interrupted', data: { sessionID: state.sessionId, reason: 'user' } }));
      return json({ data: { interrupted: true } });
    }
    if (url.pathname === '/__state') return json(state);
    return new Response('not found', { status: 404 });
  },
});
console.log('server listening on http://127.0.0.1:' + server.port);
`;

let dir = '';
let binary = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'harnesys-opencode-driver-'));
  binary = join(dir, 'fake-opencode');
  writeFileSync(binary, FAKE_OPENCODE, { mode: 0o755 });
  chmodSync(binary, 0o755);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function collect(iterable: AsyncIterable<HarnessStreamEvent>): Promise<HarnessStreamEvent[]> {
  const events: HarnessStreamEvent[] = [];
  for await (const event of iterable) {
    events.push(event);
  }
  return events;
}

describe('OpencodeDriver', () => {
  test('streams text, tools, usage and completion', async () => {
    const driver = new OpencodeDriver(() => binary);
    const session = await driver.createSession({
      orgId: 'org-1',
      threadId: 'thread-1',
      agentId: 'agent-1',
      cwd: dir,
      instructions: 'Be helpful',
      model: 'provider/model',
      env: { PATH: process.env.PATH ?? '' },
      persistSession: true,
    });
    try {
      expect(session.nativeSessionId).toBe('sess-1');
      const events = await collect(session.runTurn({ input: { text: 'hello' } }));
      expect(events.some((event) => event.type === 'text-delta')).toBe(true);
      expect(
        events.some((event) => event.type === 'reasoning-delta' && event.text === 'think'),
      ).toBe(true);
      expect(
        events.some((event) => event.type === 'model.retry' && event.message === 'retry later'),
      ).toBe(true);
      const toolEvents = events.filter((event) => event.type === 'tool');
      expect(toolEvents.map((event) => (event.type === 'tool' ? event.phase : ''))).toEqual([
        'streaming',
        'streaming',
        'requested',
        'completed',
      ]);
      const usage = events.find((event) => event.type === 'model.usage');
      expect(usage && usage.type === 'model.usage' ? usage.usage.promptTokens : null).toBe(10);
      expect(events.at(-1)).toMatchObject({ type: 'run.completed', text: 'Hello' });
    } finally {
      await session.close();
    }
  });

  test('parks on permission.asked and resumes with the reply', async () => {
    const driver = new OpencodeDriver(() => binary);
    const session = await driver.createSession({
      orgId: 'org-1',
      threadId: 'thread-1',
      agentId: 'agent-1',
      cwd: dir,
      instructions: '',
      env: { PATH: process.env.PATH ?? '' },
      persistSession: true,
    });
    try {
      const first = await collect(session.runTurn({ input: { text: 'ask' } }));
      expect(first.at(-1)).toMatchObject({
        type: 'ask',
        askId: 'per-1',
        source: 'permission',
      });
      const second = await collect(
        session.runTurn({
          input: null,
          resume: { askId: 'per-1', payload: { approved: true } },
        }),
      );
      expect(second.some((event) => event.type === 'text-delta')).toBe(true);
      expect(second.at(-1)).toMatchObject({ type: 'run.completed', text: 'Approved' });
    } finally {
      await session.close();
    }
  });

  test('maps native built-in tool policies to session permission rules', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'harnesys-opencode-builtins-'));
    const log = join(dir2, 'calls.jsonl');
    try {
      const driver = new OpencodeDriver(() => binary);
      const created = await driver.createSession({
        orgId: 'org-1',
        threadId: 'thread-1',
        agentId: 'agent-1',
        cwd: dir,
        instructions: '',
        env: { PATH: process.env.PATH ?? '', TEST_LOG: log },
        options: { builtinToolsMode: 'selected', builtinTools: ['read', 'grep'] },
        persistSession: true,
      });
      await created.close();
      const resumed = await driver.resumeSession({
        orgId: 'org-1',
        threadId: 'thread-1',
        agentId: 'agent-1',
        cwd: dir,
        instructions: '',
        env: { PATH: process.env.PATH ?? '', TEST_LOG: log },
        options: { builtinToolsMode: 'none' },
        resumeNativeSessionId: 'sess-1',
        nativeSessionId: 'sess-1',
        persistSession: true,
      });
      await resumed.close();
      const calls = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const create = calls.find((entry) => entry.create !== undefined)?.create as Record<
        string,
        unknown
      >;
      const createdRules = create.permissions as Array<Record<string, unknown>>;
      expect(createdRules.every((rule) => rule.effect === 'deny')).toBe(true);
      expect(createdRules.map((rule) => rule.action)).not.toContain('read');
      expect(createdRules.map((rule) => rule.action)).not.toContain('grep');
      expect(createdRules.map((rule) => rule.action)).toContain('shell');
      const patch = calls.find((entry) => entry.patch !== undefined)?.patch as Record<
        string,
        unknown
      >;
      const patchedRules = patch.permissions as Array<Record<string, unknown>>;
      expect(patchedRules.map((rule) => rule.action)).toContain('read');
      expect(patchedRules.map((rule) => rule.action)).toContain('shell');
      expect(patchedRules.every((rule) => rule.effect === 'deny')).toBe(true);
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  test('passes effort as model variant and applies mode/model on create and resume', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'harnesys-opencode-variant-'));
    const log = join(dir2, 'calls.jsonl');
    try {
      const driver = new OpencodeDriver(() => binary);
      const input = {
        orgId: 'org-1',
        threadId: 'thread-1',
        agentId: 'agent-1',
        cwd: dir,
        instructions: '',
        model: 'provider/model',
        effort: 'high',
        mode: 'plan',
        env: { PATH: process.env.PATH ?? '', TEST_LOG: log },
        persistSession: true,
      };
      const created = await driver.createSession(input);
      await created.close();
      const resumed = await driver.resumeSession({
        ...input,
        resumeNativeSessionId: 'sess-1',
        nativeSessionId: 'sess-1',
        effort: 'low',
      });
      await resumed.close();
      const calls = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const create = calls.find((entry) => entry.create !== undefined)?.create as Record<
        string,
        unknown
      >;
      expect(create.model).toEqual({ providerID: 'provider', id: 'model', variant: 'high' });
      expect(create.agent).toBe('plan');
      const agents = calls.filter((entry) => entry.agent !== undefined).map((entry) => entry.agent);
      expect(agents).toContainEqual({ agent: 'plan' });
      const models = calls.filter((entry) => entry.model !== undefined).map((entry) => entry.model);
      expect(models).toContainEqual({
        model: { providerID: 'provider', id: 'model', variant: 'high' },
      });
      expect(models).toContainEqual({
        model: { providerID: 'provider', id: 'model', variant: 'low' },
      });
      expect(agents.filter((entry) => (entry as { agent?: string }).agent === 'plan')).toHaveLength(
        2,
      );
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  test('propagates model switching errors instead of swallowing them', async () => {
    const driver = new OpencodeDriver(() => binary);
    await expect(
      driver.createSession({
        orgId: 'org-1',
        threadId: 'thread-1',
        agentId: 'agent-1',
        cwd: dir,
        instructions: '',
        model: 'provider/bad-model',
        env: { PATH: process.env.PATH ?? '' },
        persistSession: true,
      }),
    ).rejects.toThrow(/model failed \(400\)/);
  });

  test('lists enabled models with efforts and default effort', async () => {
    const driver = new OpencodeDriver(() => binary);
    const models = await driver.listModels({
      pathEnv: process.env.PATH ?? '',
      binaryPath: binary,
    });
    expect(models).toEqual([
      {
        id: 'prov/model-a',
        label: 'Model A',
        provider: 'prov',
        model: 'model-a',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        default: true,
      },
    ]);
  });

  test('propagates rejected permission replies and resumes the turn', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'harnesys-opencode-reject-'));
    const log = join(dir2, 'calls.jsonl');
    try {
      const driver = new OpencodeDriver(() => binary);
      const input = {
        orgId: 'org-1',
        threadId: 'thread-1',
        agentId: 'agent-1',
        cwd: dir,
        instructions: '',
        env: { PATH: process.env.PATH ?? '', TEST_LOG: log },
        persistSession: true,
      };
      const session = await driver.createSession(input);
      try {
        const first = await collect(session.runTurn({ input: { text: 'ask' } }));
        expect(first.at(-1)).toMatchObject({ type: 'ask', askId: 'per-1' });
        const second = await collect(
          session.runTurn({
            input: null,
            resume: { askId: 'per-1', payload: { approved: false }, rejected: true, note: 'no' },
          }),
        );
        expect(second.at(-1)).toMatchObject({ type: 'run.completed', text: 'Rejected' });
        const entries = readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as Record<string, unknown>);
        expect(entries.find((entry) => entry.permission !== undefined)?.permission).toEqual({
          decision: 'reject',
          message: 'no',
        });
      } finally {
        await session.close();
      }
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  test('maps MCP elicitation forms to asks and replies with field-keyed answers', async () => {
    const dir2 = mkdtempSync(join(tmpdir(), 'harnesys-opencode-forms-'));
    const log = join(dir2, 'calls.jsonl');
    try {
      const driver = new OpencodeDriver(() => binary);
      const session = await driver.createSession({
        orgId: 'org-1',
        threadId: 'thread-1',
        agentId: 'agent-1',
        cwd: dir,
        instructions: '',
        env: { PATH: process.env.PATH ?? '', TEST_LOG: log },
        persistSession: true,
      });
      try {
        const first = await collect(session.runTurn({ input: { text: 'form' } }));
        expect(first.at(-1)).toMatchObject({
          type: 'ask',
          askId: 'frm_1',
          source: 'ask_user',
          prompt: 'Choose a color',
          schema: { type: 'object', options: [{ id: 'red', label: 'Red' }] },
        });
        const second = await collect(
          session.runTurn({
            input: null,
            resume: { askId: 'frm_1', payload: { optionIds: ['red'] } },
          }),
        );
        expect(second.at(-1)).toMatchObject({ type: 'run.completed', text: 'Form answered' });
        const entries = readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as Record<string, unknown>);
        expect(entries.find((entry) => entry.formReply !== undefined)?.formReply).toEqual({
          answer: { answer: 'red' },
        });
      } finally {
        await session.close();
      }
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });

  test('rejects a pending ask after a server restart instead of hanging', async () => {
    const driver = new OpencodeDriver(() => binary);
    const input = {
      orgId: 'org-1',
      threadId: 'thread-1',
      agentId: 'agent-1',
      cwd: dir,
      instructions: '',
      env: { PATH: process.env.PATH ?? '' },
      persistSession: true,
    };
    const first = await driver.createSession(input);
    const asked = await collect(first.runTurn({ input: { text: 'ask' } }));
    expect(asked.at(-1)).toMatchObject({ type: 'ask', askId: 'per-1' });
    await first.close();
    const resumed = await driver.resumeSession({
      ...input,
      nativeSessionId: 'sess-1',
      resumeNativeSessionId: 'sess-1',
    });
    try {
      await expect(
        collect(
          resumed.runTurn({
            input: null,
            resume: { askId: 'per-1', payload: { approved: true } },
          }),
        ),
      ).rejects.toThrow(/No pending OpenCode permission request: per-1/);
    } finally {
      await resumed.close();
    }
  });

  test('maps execution failure to run.failed', async () => {
    const driver = new OpencodeDriver(() => binary);
    const session = await driver.createSession({
      orgId: 'org-1',
      threadId: 'thread-1',
      agentId: 'agent-1',
      cwd: dir,
      instructions: '',
      env: { PATH: process.env.PATH ?? '' },
      persistSession: true,
    });
    try {
      const events = await collect(session.runTurn({ input: { text: 'fail' } }));
      expect(events.at(-1)).toMatchObject({
        type: 'run.failed',
        code: 'rate_limit',
        message: 'limit hit',
      });
    } finally {
      await session.close();
    }
  });
});
