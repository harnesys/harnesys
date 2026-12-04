import { describe, expect, test } from 'bun:test';
import type { LlmNoteProvider } from '../../application/llm-notes.ts';
import { WaitInterrupt } from '../../domain/errors.ts';
import { coreCapability } from '../../packs/core/index.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { WAIT_TOOL_DESCRIPTION, wait } from './graph-control.ts';

const ctx = {} as ToolContext;

async function catchWait(input: Record<string, unknown>): Promise<unknown> {
  try {
    await wait().execute(input, ctx);
  } catch (error) {
    return error;
  }
  throw new Error('expected WaitInterrupt');
}

describe('wait tool contract', () => {
  test('parks on a timer or signal, never on a subagent', () => {
    const description = wait().description;
    expect(description).toBe(WAIT_TOOL_DESCRIPTION);
    expect(description).toContain('never on a subagent');
    expect(description).toContain('Never wait for agents_spawn children');
    expect(description).toContain('steering messages');
    expect(description).toContain('holds those messages');
    expect(description).toContain('Do not poll or sleep for a child');
    expect(description).toContain('a map fan-out result');
  });

  test('has no child or spawn target in its schema', () => {
    const schema = wait().input as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties).sort()).toEqual(['delayMs', 'signal', 'timeoutMs']);
  });

  test('keeps legitimate timer and signal waits', async () => {
    expect(await catchWait({ delayMs: 25 })).toBeInstanceOf(WaitInterrupt);
    const signal = await catchWait({ signal: 'issue:42', timeoutMs: 100 });
    expect(signal).toBeInstanceOf(WaitInterrupt);
    expect((signal as WaitInterrupt).wakeKey).toBe('issue:42');
  });

  test('core pack advertises the same wait contract', () => {
    const meta = coreCapability.meta.tools.find((tool) => tool.name === 'wait');
    expect(meta?.description).toBe(WAIT_TOOL_DESCRIPTION);
  });

  test('core note routes spawned children to steering, not wait', async () => {
    const created = coreCapability.create({ ports: {} } as never);
    let providers: LlmNoteProvider[] = [];
    if (created.notes !== undefined) {
      providers = Array.isArray(created.notes) ? created.notes : [created.notes];
    }
    const notes = (await Promise.all(providers.map((provider) => provider({} as never)))).flat();
    const text = notes.find((note) => note.tag === 'core-tools')?.text ?? '';
    expect(text).toContain('never for an agents_spawn child');
    expect(text).toContain('steering message');
  });
});
