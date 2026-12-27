import { describe, expect, test } from 'bun:test';
import { capabilityNoteProviders } from './agent-identity.ts';
import { capabilityDigest, capabilityNote } from './capability-digest.ts';
import type { ExplainEntry } from './capability-explain.ts';
import type { CapabilitySet } from './capability-set.ts';

function entry(partial: Partial<ExplainEntry> & { item: string }): ExplainEntry {
  return {
    kind: 'tool',
    source: 'pack:alpha',
    status: 'granted',
    reason: 'pack create',
    ...partial,
  };
}

describe('capabilityDigest', () => {
  test('lists only absent tool entries with reasons', () => {
    const lines = capabilityDigest([
      entry({ item: 'ok_tool', status: 'granted' }),
      entry({
        item: 'shell',
        status: 'denied-by-permission',
        reason: 'operation "process" is denied',
      }),
      entry({ item: 'note-x', kind: 'note', status: 'disabled', reason: 'irrelevant' }),
      entry({ item: 'wait', status: 'denied-by-universe', reason: 'interactive tool' }),
    ]);
    expect(lines).toEqual(['shell — operation "process" is denied', 'wait — interactive tool']);
  });

  test('groups absent tools sharing one source and reason into a single line', () => {
    const lines = capabilityDigest([
      entry({
        item: 'brightdata__scrape',
        source: 'mcp:brightdata',
        status: 'denied-by-universe',
        reason: 'server not in agent mcpServers',
      }),
      entry({
        item: 'brightdata__extract',
        source: 'mcp:brightdata',
        status: 'denied-by-universe',
        reason: 'server not in agent mcpServers',
      }),
      entry({
        item: 'brightdata__search',
        source: 'mcp:brightdata',
        status: 'denied-by-universe',
        reason: 'server not in agent mcpServers',
      }),
      entry({
        item: 'tiny__one',
        source: 'mcp:tiny',
        status: 'denied-by-universe',
        reason: 'server not in agent mcpServers',
      }),
    ]);
    expect(lines).toEqual([
      'mcp:brightdata — 3 tools: server not in agent mcpServers',
      'tiny__one — server not in agent mcpServers',
    ]);
  });

  test('deferred tools stay out of the note; the deferred catalog owns them', () => {
    const lines = capabilityDigest([
      entry({ item: 'write_file', status: 'deferred', reason: 'agent exposure override' }),
      entry({
        item: 'shell',
        status: 'denied-by-permission',
        reason: 'operation "process" is denied',
      }),
    ]);
    expect(lines).toEqual(['shell — operation "process" is denied']);
  });

  test('note is null when nothing is absent', () => {
    expect(capabilityNote([])).toBeNull();
    expect(capabilityNote(['wait — interactive tool'])?.tag).toBe('capabilities');
  });

  test('capability notes are persisted run-refresh context snapshots', async () => {
    const set: CapabilitySet = {
      registry: new Map(),
      packOutputs: new Map(),
      skills: [],
      mcpServers: [],
      subagents: [],
      notes: [],
      pathEntries: [],
      explain: [entry({ item: 'wait', status: 'denied-by-universe', reason: 'interactive tool' })],
      fatal: [],
      boundaries: { packs: new Map(), tools: new Map(), skills: new Map() },
      openSkills: false,
    };
    const [provider] = capabilityNoteProviders(set);
    expect(provider?.contextKind).toBe('capabilities');
    expect(provider?.contextRefresh).toBe('run');
    const notes = await provider?.({
      agentId: 'a',
      runId: 'r',
      sessionId: 's',
      nodeId: 'think',
      steps: 0,
      state: {},
    });
    expect(notes?.[0]?.tag).toBe('capabilities');
    expect(notes?.[0]?.text).toContain('wait — interactive tool');
  });
});
