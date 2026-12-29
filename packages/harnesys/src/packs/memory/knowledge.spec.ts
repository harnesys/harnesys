import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { KnowledgePort, KnowledgeSourceRef } from '../../ports/memory.ts';
import { knowledgeMemoryCapability } from './knowledge.ts';

function scopeWith(sourceIds: string[]): CapabilityScope {
  return {
    orgId: 'org-1',
    agentId: 'agent-1',
    hostId: 'host-1',
    sourceIds,
    threadId: 'thread-1',
  };
}

function portWith(corpus: KnowledgeSourceRef[]): KnowledgePort {
  return {
    corpus: () => Promise.resolve(corpus),
    search: () => Promise.resolve([]),
  };
}

const INDEXED: KnowledgeSourceRef = {
  name: 'Docs',
  path: '/srv/docs',
  pathUnavailable: null,
  indexed: true,
};
const NOT_INDEXED: KnowledgeSourceRef = { ...INDEXED, indexed: false };

describe('knowledge-memory pack exposure', () => {
  test('a run without shared sources exposes no knowledge tools and no instructions', () => {
    const built = knowledgeMemoryCapability.create({
      ports: { knowledge: portWith([]) },
      spec: {},
      scope: scopeWith([]),
    });
    expect(built.tools ?? []).toEqual([]);
    expect(built.instructions).toBeUndefined();
  });

  test('shared sources expose tools and the static usage instructions', () => {
    const built = knowledgeMemoryCapability.create({
      ports: { knowledge: portWith([NOT_INDEXED]) },
      spec: {},
      scope: scopeWith(['src-1']),
    });
    expect((built.tools ?? []).map((tool) => tool.name)).toEqual([
      'knowledge_search',
      'knowledge_read',
      'knowledge',
    ]);
    expect(built.instructions).toContain('knowledge_search');
  });

  test('an indexed shared source exposes tools and the usage instructions', () => {
    const built = knowledgeMemoryCapability.create({
      ports: { knowledge: portWith([INDEXED]) },
      spec: {},
      scope: scopeWith(['src-1']),
    });
    expect((built.tools ?? []).map((tool) => tool.name)).toEqual([
      'knowledge_search',
      'knowledge_read',
      'knowledge',
    ]);
    expect(built.instructions).toContain('knowledge_search');
  });
});
