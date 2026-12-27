import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Event } from '../domain/snapshot.ts';
import type { SkillRegistry } from '../ports/skills.ts';
import type { CapabilityUniverse } from './capability-set.ts';
import { compileOrThrow } from './compile.ts';
import type { GraphOpts } from './graph.ts';
import { startGraph } from './graph.ts';

function skillsRegistry(): SkillRegistry {
  return {
    list: () => [
      { name: 'review', description: 'Review code', whenToUse: 'when reviewing', origin: 'org' },
    ],
    load: (id) => ({
      name: id,
      description: 'Review code',
      whenToUse: 'when reviewing',
      origin: 'org',
      instructions: 'FULL REVIEW BODY',
      files: ['references/checklist.md'],
    }),
    loadFile: (_id, path) => ({ path, content: 'file body' }),
    reload: () => undefined,
  };
}

function agentOf(modeInstructions: string): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    budget: { maxSteps: 5, policy: 'error' },
    modePrompt: { id: 'plan', name: 'Plan', instructions: modeInstructions },
    modeSkills: ['review'],
    graph: {
      nodes: {
        start: { type: 'core:start' },
        end: { type: 'core:end' },
      },
      edges: [{ from: 'start', to: 'end' }],
    },
  };
}

async function runTurn(
  state: InMemoryRuntimeState,
  agent: AgentDefinition,
  text: string,
): Promise<Event[]> {
  const opts: GraphOpts = {
    agent,
    input: { text },
    state,
    models: [],
    toolRegistry: new Map(),
    paths: { cwd: '/tmp' },
    plan: compileOrThrow(agent),
    toolMessages: 'barrier',
    agents: { resolve: () => undefined },
    skills: skillsRegistry(),
    universe: {
      skillsPolicy: 'open',
      skillsEnabled: true,
    } as CapabilityUniverse,
  };
  const events: Event[] = [];
  for await (const event of startGraph(opts)) {
    events.push(event);
  }
  return events;
}

describe('context events in graph transcript', () => {
  test('appends mode context once, keeps prefix stable across turns and supersedes on change', async () => {
    const state = new InMemoryRuntimeState('thread-context');
    const first = await runTurn(state, agentOf('Plan first.'), 'hello');
    const firstContext = first.filter((event) => event.type === 'context.event');
    expect(firstContext).toHaveLength(3);
    expect(firstContext.map((event) => event.metadata?.kind)).toEqual([
      'working_directory',
      'mode_directive',
      'budget_policy',
    ]);
    const modeContext = firstContext[1];
    expect(modeContext?.metadata?.text).toContain('FULL REVIEW BODY');
    expect(modeContext?.metadata?.text).toContain('references/checklist.md');
    expect(firstContext[0]?.metadata?.text).toContain('<working-directory>');
    expect(firstContext[0]?.metadata?.text).toContain('/tmp');

    const afterFirst = JSON.parse(JSON.stringify((await state.load())?.state.messages)) as Array<
      Record<string, unknown>
    >;
    expect(afterFirst[0]).toMatchObject({ role: 'user', content: 'hello' });
    expect(afterFirst[1]).toMatchObject({
      role: 'user',
      kind: 'context',
      contextKind: 'working_directory',
    });
    expect(afterFirst[2]).toMatchObject({
      role: 'user',
      kind: 'context',
      contextKind: 'mode_directive',
    });
    const prefixBefore = JSON.stringify(afterFirst);
    const firstLength = afterFirst.length;

    const second = await runTurn(state, agentOf('Plan first.'), 'again');
    expect(second.filter((event) => event.type === 'context.event')).toHaveLength(0);
    const afterSecond = JSON.parse(JSON.stringify((await state.load())?.state.messages)) as Array<
      Record<string, unknown>
    >;
    expect(JSON.stringify(afterSecond.slice(0, firstLength))).toBe(prefixBefore);
    expect(afterSecond).toHaveLength(firstLength + 1);
    const secondPrefix = JSON.stringify(afterSecond);
    const secondLength = afterSecond.length;

    const third = await runTurn(state, agentOf('Plan differently.'), 'changed');
    const thirdContext = third.filter((event) => event.type === 'context.event');
    expect(thirdContext).toHaveLength(1);
    expect(thirdContext[0]?.metadata?.supersedes).toBe(true);
    const afterThird = (await state.load())?.state.messages as Array<Record<string, unknown>>;
    expect(JSON.stringify(afterThird.slice(0, secondLength))).toBe(secondPrefix);
    const latest = afterThird[afterThird.length - 1];
    expect(latest).toMatchObject({ kind: 'context', contextKind: 'mode_directive' });
    expect(String(latest?.content)).toContain('Supersedes earlier mode context.');
  });
});
