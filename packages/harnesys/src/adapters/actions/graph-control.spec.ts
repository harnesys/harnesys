import { describe, expect, test } from 'bun:test';
import { WaitInterrupt } from '../../domain/errors.ts';
import { coreCapability } from '../../packs/core/index.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { PROMPT_GUIDANCE_TEXT } from '../../prompts/guidance.ts';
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
    expect(description).toContain('preempts a delayMs pause');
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

  test('delegation guidance routes spawned children to steering, not wait', () => {
    const created = coreCapability.create({ ports: {} } as never);
    const text = created.instructions ?? '';
    expect(text).not.toContain('agents_spawn');
    expect(PROMPT_GUIDANCE_TEXT.delegation).toContain('settle report');
    expect(PROMPT_GUIDANCE_TEXT.delegation).toContain('Do not wait, sleep, or poll');
  });
});
