import { describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import { compileOrThrow } from './compile.ts';
import { startGraph } from './graph.ts';
import { contextNoteProvider, type LlmNoteProvider } from './llm-notes.ts';

function agentOf(): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    budget: { maxSteps: 5, policy: 'error' },
    graph: {
      nodes: {
        start: { type: 'core:start' },
        end: { type: 'core:end' },
      },
      edges: [{ from: 'start', to: 'end' }],
    },
  };
}

async function runWithObservedUserText(input: unknown, notes: LlmNoteProvider[]): Promise<void> {
  const agent = agentOf();
  for await (const _event of startGraph({
    agent,
    input,
    state: new InMemoryRuntimeState('session-1'),
    models: [],
    toolRegistry: new Map(),
    plan: compileOrThrow(agent),
    toolMessages: 'barrier',
    agents: { resolve: () => undefined },
    notes,
  })) {
    // drain run
  }
}

function captureUserText(seen: Array<string | undefined>): LlmNoteProvider[] {
  return [
    contextNoteProvider('memory_semantic', (ctx) => {
      seen.push(ctx.userText);
      return [];
    }),
  ];
}

describe('graph note context userText', () => {
  test('uses the latest user message text for message-array input', async () => {
    const seen: Array<string | undefined> = [];
    await runWithObservedUserText(
      {
        messages: [
          { role: 'user', content: 'older question that should not be used' },
          { role: 'assistant', content: 'assistant answer that should be ignored' },
          { role: 'user', content: 'latest user question about memory retrieval' },
        ],
      },
      captureUserText(seen),
    );
    expect(seen).toEqual(['latest user question about memory retrieval']);
  });

  test('extracts text parts from array content and ignores non-text parts', async () => {
    const seen: Array<string | undefined> = [];
    await runWithObservedUserText(
      {
        messages: [
          { role: 'user', content: 'earlier user text' },
          {
            role: 'user',
            content: [
              { type: 'image', mediaType: 'image/png', data: 'base64' },
              { type: 'text', text: 'inspect this screenshot' },
              { type: 'file', mediaType: 'application/pdf', data: 'base64' },
              { type: 'text', text: 'and fix the layout issue' },
            ],
          },
        ],
      },
      captureUserText(seen),
    );
    expect(seen).toEqual(['inspect this screenshot\nand fix the layout issue']);
  });

  test('preserves string input as userText', async () => {
    const seen: Array<string | undefined> = [];
    await runWithObservedUserText('string input question', captureUserText(seen));
    expect(seen).toEqual(['string input question']);
  });
});
