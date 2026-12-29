import type { CapabilityScope } from '../../domain/pack.ts';
import type { KnowledgePort, KnowledgeSourceRef } from '../../ports/memory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

export interface CreateKnowledgeToolsParams {
  port: KnowledgePort;
  resolveScope: () => CapabilityScope;
  topK?: number | (() => number | undefined);
}

interface KnowledgeSearchToolInput {
  query: string;
  sourcePath?: string;
  limit?: number;
}

interface KnowledgeReadToolInput {
  id: string;
  sourcePath?: string;
  offset?: number;
  maxChars?: number;
}

interface KnowledgeToolError {
  error: true;
  code: string;
  message: string;
}

const NOT_CONFIGURED: KnowledgeToolError = {
  error: true,
  code: 'KNOWLEDGE_NOT_CONFIGURED',
  message:
    'no knowledge source is shared with this run. Steps for the user: open the Sources page → add the documents (repository or folder) → share the source with this agent (agent settings → Sources) → in Sources → the source → enable indexing (pick paths or "index entire source") → run reindex. knowledge_search answers once the first chunk is indexed; report these steps instead of retrying.',
};

function refLabel(source: KnowledgeSourceRef): string {
  if (source.path !== null) {
    return `"${source.name}" (${source.path})`;
  }
  switch (source.pathUnavailable) {
    case 'ssh':
      return `"${source.name}" (remote over SSH; no local path on this host)`;
    case 'other-host':
      return `"${source.name}" (on another host; no local path here)`;
    case 'legacy':
      return `"${source.name}" (legacy layout; ask the user to relocate it)`;
    default:
      return `"${source.name}" (not materialized on this host)`;
  }
}

function normalizePath(value: string): string {
  const trimmed = value.trim();
  const withoutTrailing = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
  return withoutTrailing.normalize('NFC');
}

function sourceNotShared(sourcePath: string, corpus: KnowledgeSourceRef[]): KnowledgeToolError {
  const available = corpus.map(refLabel).join(', ');
  return {
    error: true,
    code: 'KNOWLEDGE_SOURCE_NOT_SHARED',
    message: `source path ${sourcePath} is not among the knowledge sources shared with this run (${available}). Ask the user to share it: Sources page → the source → share to this agent, then index it (select paths or "index entire source").`,
  };
}

function sourceNotIndexed(source: KnowledgeSourceRef): KnowledgeToolError {
  return {
    error: true,
    code: 'KNOWLEDGE_SOURCE_NOT_INDEXED',
    message: `source ${refLabel(source)} is shared with this run but nothing is indexed in it yet, so a search cannot match anything. Ask the user: Sources page → the source → add paths to the knowledge index (or switch it to "index entire source") → start reindex; then search again.`,
  };
}

function noSharedSourceIndexed(corpus: KnowledgeSourceRef[]): KnowledgeToolError {
  return {
    error: true,
    code: 'KNOWLEDGE_SOURCE_NOT_INDEXED',
    message: `none of the knowledge sources shared with this run (${corpus.map(refLabel).join(', ')}) has an indexed corpus yet, so a search cannot match anything. Ask the user: Sources page → pick a source → add paths to the knowledge index (or "index entire source") → start reindex; then search again.`,
  };
}

const KNOWLEDGE_ACTIONS = ['search', 'read'] as const;
type KnowledgeAction = (typeof KNOWLEDGE_ACTIONS)[number];

interface KnowledgeActionInput extends KnowledgeSearchToolInput, KnowledgeReadToolInput {
  action?: unknown;
}

function isKnowledgeAction(value: unknown): value is KnowledgeAction {
  return typeof value === 'string' && (KNOWLEDGE_ACTIONS as readonly unknown[]).includes(value);
}

function invalidKnowledgeAction(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${KNOWLEDGE_ACTIONS.join(', ')}. Use action "search" to query the indexed corpus, or "read" to read a hit by id.`;
}

export function createKnowledgeTools(params: CreateKnowledgeToolsParams): ToolDefinition[] {
  const { port } = params;
  const configuredTopK = params.topK;
  let topKOf: (() => number | undefined) | undefined;
  if (typeof configuredTopK === 'function') {
    topKOf = configuredTopK;
  } else if (configuredTopK !== undefined) {
    topKOf = () => configuredTopK;
  }
  async function pickCorpus(
    explicit: string | undefined,
  ): Promise<KnowledgeSourceRef | { error: KnowledgeToolError }> {
    const corpus = await port.corpus();
    if (corpus.length === 0) {
      return { error: NOT_CONFIGURED };
    }
    if (explicit !== undefined && explicit.trim() !== '') {
      return pickExplicit(corpus, explicit);
    }
    const first = corpus.find((source) => source.indexed && source.path !== null);
    if (first !== undefined) {
      return first;
    }
    return { error: noSharedSourceIndexed(corpus) };
  }
  function pickExplicit(
    corpus: KnowledgeSourceRef[],
    wanted: string,
  ): KnowledgeSourceRef | { error: KnowledgeToolError } {
    const key = normalizePath(wanted);
    const match = corpus.find(
      (source) => source.path !== null && normalizePath(source.path) === key,
    );
    if (match === undefined) {
      return { error: sourceNotShared(wanted, corpus) };
    }
    if (!match.indexed) {
      return { error: sourceNotIndexed(match) };
    }
    return match;
  }
  async function executeSearch(input: KnowledgeSearchToolInput) {
    const picked = await pickCorpus(input.sourcePath);
    if ('error' in picked) {
      return picked.error;
    }
    return await port.search({
      sourcePath: picked.path ?? undefined,
      query: input.query,
      limit: input.limit ?? topKOf?.(),
    });
  }
  async function executeRead(input: KnowledgeReadToolInput) {
    if (!port.read) {
      return {
        error: true,
        code: 'KNOWLEDGE_READ_UNSUPPORTED',
        message:
          'this knowledge port has no read(): relay to the user that document reading is unavailable for it; search hits still carry their text',
      } satisfies KnowledgeToolError;
    }
    const picked = await pickCorpus(input.sourcePath);
    if ('error' in picked) {
      return picked.error;
    }
    const result = await port.read({
      sourcePath: picked.path ?? undefined,
      id: input.id,
    });
    if (input.offset === undefined && input.maxChars === undefined) {
      return result;
    }
    const totalChars = result.text.length;
    const offset = input.offset ?? 0;
    const end =
      input.maxChars === undefined ? totalChars : Math.min(totalChars, offset + input.maxChars);
    const text = offset >= totalChars ? '' : result.text.slice(offset, end);
    const sliced = { ...result, text, totalChars, offset };
    if (offset + text.length < totalChars) {
      return { ...sliced, nextOffset: offset + text.length };
    }
    return sliced;
  }
  return [
    tool('knowledge_search', {
      group: 'memory',
      description:
        'Search the knowledge corpus of the sources shared with this run; omit sourcePath to search the first indexed shared source. sourcePath is the absolute source root from source_list or sources action "list" (a worktree path is rejected; use grep/glob for worktree files). An empty result means "indexed, no matches" — a missing or unindexed source returns an actionable error (KNOWLEDGE_NOT_CONFIGURED / KNOWLEDGE_SOURCE_NOT_SHARED / KNOWLEDGE_SOURCE_NOT_INDEXED) whose message lists the user-facing setup steps: relay them instead of retrying.',
      input: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
          sourcePath: {
            type: 'string',
            description:
              'Absolute source root shared with this run; omit for the first indexed one',
          },
          limit: { type: 'integer', minimum: 1, description: 'Max hits' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input) {
        return await executeSearch(input as KnowledgeSearchToolInput);
      },
    }),
    tool('knowledge_read', {
      group: 'memory',
      description:
        'Read a knowledge document by id from search hits; the owning source must be shared with this run. sourcePath is the absolute source root from source_list or sources action "list". Missing setup answers with the same actionable errors as knowledge_search. By default returns the whole document; pass offset and/or maxChars (max 100000) to read a slice: the response then includes totalChars, offset and nextOffset when more text remains.',
      input: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Knowledge chunk / document id' },
          sourcePath: {
            type: 'string',
            description:
              'Absolute source root shared with this run; omit for the first indexed one',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'Character offset to start reading from (default 0)',
          },
          maxChars: {
            type: 'integer',
            minimum: 1,
            maximum: 100000,
            description: 'Maximum characters to return (1..100000); omit to read to the end',
          },
        },
        required: ['id'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input) {
        return await executeRead(input as KnowledgeReadToolInput);
      },
    }),
    tool('knowledge', {
      group: 'memory',
      description:
        'Search or read the indexed knowledge corpus of sources shared with this run, by action. action "search" takes query (required), optional sourcePath (absolute source root; omit for the first indexed shared source) and optional limit. action "read" takes id from a search hit (required), optional sourcePath, and optional offset (>=0) plus maxChars (1..100000) to slice the document. knowledge_search and knowledge_read are the same operations. An empty search means "indexed, no matches"; missing setup returns KNOWLEDGE_NOT_CONFIGURED, KNOWLEDGE_SOURCE_NOT_SHARED or KNOWLEDGE_SOURCE_NOT_INDEXED with setup steps — relay them instead of retrying. Both actions are reads.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...KNOWLEDGE_ACTIONS],
            description:
              'search = query the indexed corpus; read = read one document by id from a search hit.',
          },
          query: { type: 'string', description: 'search: query text' },
          id: { type: 'string', description: 'read: knowledge chunk / document id' },
          sourcePath: {
            type: 'string',
            description:
              'Absolute source root shared with this run; omit for the first indexed one',
          },
          limit: { type: 'integer', minimum: 1, description: 'search: max hits' },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'read: character offset to start from (default 0)',
          },
          maxChars: {
            type: 'integer',
            minimum: 1,
            maximum: 100000,
            description: 'read: maximum characters to return (1..100000); omit to read to the end',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      sideEffect: 'read',
      async execute(input) {
        const parsed = (input ?? {}) as KnowledgeActionInput;
        if (!isKnowledgeAction(parsed.action)) {
          throw new Error(invalidKnowledgeAction(parsed.action));
        }
        if (parsed.action === 'search') {
          if (typeof parsed.query !== 'string' || parsed.query.trim() === '') {
            throw new Error('query must be a non-empty string for action "search"');
          }
          return await executeSearch(parsed);
        }
        if (typeof parsed.id !== 'string' || parsed.id.trim() === '') {
          throw new Error('id must be a non-empty string for action "read"');
        }
        return await executeRead(parsed);
      },
    }),
  ];
}
