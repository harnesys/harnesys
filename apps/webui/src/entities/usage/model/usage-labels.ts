export interface UsagePurposeInfo {
  label: string;
  description: string;
}

export const USAGE_PURPOSE_INFO: Record<string, UsagePurposeInfo> = {
  'run.chat': {
    label: 'Agent chat',
    description: 'Conversation and tool-loop model calls during agent runs',
  },
  'run.compact': {
    label: 'Compaction',
    description: 'Context summaries written when conversation history is compacted',
  },
  'graph.route': {
    label: 'Graph routing',
    description: 'Router nodes deciding the next edge in an agent graph',
  },
  'tool.decide': {
    label: 'Tool decisions',
    description: 'Decision model calls made by tools',
  },
  'tool.auto_mode': {
    label: 'Auto mode classifier',
    description: 'Permission request classification by auto mode',
  },
  'workflow.decision': {
    label: 'Workflow decisions',
    description: 'Decision nodes executed inside workflows',
  },
  'workflow.llm': {
    label: 'Workflow LLM',
    description: 'LLM nodes executed inside workflows',
  },
  'guard.tool_output': {
    label: 'Guard · tool output',
    description: 'Content guard checks on tool results',
  },
  'guard.external_event': {
    label: 'Guard · external event',
    description: 'Content guard checks on incoming events and messages',
  },
  'guard.trigger_event': {
    label: 'Guard · trigger event',
    description: 'Content guard checks on incoming trigger events',
  },
  'guard.memory_fact': {
    label: 'Guard · memory fact',
    description: 'Content guard checks before a memory fact is written',
  },
  'guard.skill': {
    label: 'Guard · skill',
    description: 'Content guard checks on skills',
  },
  'memory.triage': {
    label: 'Memory triage',
    description: 'Promotion review of candidate memory facts',
  },
  'memory.consolidate': {
    label: 'Memory consolidation',
    description: 'Extracting and reconciling memory from conversation threads',
  },
  'memory.reflect': {
    label: 'Memory reflection',
    description: 'Periodic reflection over session and long-term facts',
  },
  'memory.embed': {
    label: 'Memory embeddings',
    description: 'Embedding memory facts for semantic search',
  },
  'knowledge.embed': {
    label: 'Knowledge embeddings',
    description: 'Indexing and semantic search over knowledge sources',
  },
  'speech.synthesize': {
    label: 'Speech synthesis',
    description: 'Text-to-speech model calls',
  },
  'speech.transcribe': {
    label: 'Transcription',
    description: 'Speech-to-text model calls',
  },
  'image.generate': {
    label: 'Image generation',
    description: 'Image model calls',
  },
  'model.probe': {
    label: 'Model probe',
    description: 'Health checks started from Models settings',
  },
  'source.commit_message': {
    label: 'Commit messages',
    description: 'Generated commit messages',
  },
  'prompt.enhance': {
    label: 'Prompt enhancement',
    description: 'Improved chat composer prompts',
  },
  'hook.prompt': {
    label: 'Hook prompts',
    description: 'Prompt model calls from agent hooks',
  },
  'eval.judge': {
    label: 'Eval judge',
    description: 'LLM judges scoring outputs in eval benches',
  },
};

export const USAGE_KIND_LABELS: Record<string, string> = {
  chat: 'Chat',
  decision: 'Decision',
  embed: 'Embedding',
  speech: 'Speech',
  transcription: 'Transcription',
  image: 'Image',
};

export function usagePurposeLabel(purpose: string | null | undefined): string {
  if (purpose === null || purpose === undefined || purpose === '') {
    return 'Unknown';
  }
  if (purpose === 'mixed') {
    return 'Mixed';
  }
  return USAGE_PURPOSE_INFO[purpose]?.label ?? purpose;
}

export function usagePurposeDescription(purpose: string | null | undefined): string {
  return purpose ? (USAGE_PURPOSE_INFO[purpose]?.description ?? '') : '';
}

export function usageKindLabel(kind: string | null | undefined): string {
  if (kind === null || kind === undefined || kind === '') {
    return 'Unknown';
  }
  return USAGE_KIND_LABELS[kind] ?? kind;
}
