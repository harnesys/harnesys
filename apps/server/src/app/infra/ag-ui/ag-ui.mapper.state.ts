import { AG_UI_PROTOCOL_VERSION } from './ag-ui.types.ts';

export interface AgUiMapperOptions {
  threadId: string;
  runId: string;
  protocolVersion?: string;
}

export interface ToolkitState {
  id: string;
  name: string;
  started: boolean;
  closed: boolean;
  args: string;
  resultSent: boolean;
}

export interface UsageAccumulator {
  model?: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
}

export interface MapperState {
  threadId: string;
  runId: string;
  protocolVersion: string;
  started: boolean;
  closed: boolean;
  idCounter: number;
  openTextId: string | null;
  openReasoningSpanId: string | null;
  openReasoningMessageId: string | null;
  sawTextDelta: boolean;
  tools: Map<string, ToolkitState>;
  toolOrder: string[];
  openSteps: Set<string>;
  activeSubagents: Map<string, string>;
  usage: Map<string, UsageAccumulator>;
}

export function createMapperState(options: AgUiMapperOptions): MapperState {
  return {
    threadId: options.threadId,
    runId: options.runId,
    protocolVersion: options.protocolVersion ?? AG_UI_PROTOCOL_VERSION,
    started: false,
    closed: false,
    idCounter: 0,
    openTextId: null,
    openReasoningSpanId: null,
    openReasoningMessageId: null,
    sawTextDelta: false,
    tools: new Map(),
    toolOrder: [],
    openSteps: new Set(),
    activeSubagents: new Map(),
    usage: new Map(),
  };
}

export function nextId(state: MapperState, kind: string): string {
  state.idCounter += 1;
  return `${state.runId}:${kind}:${state.idCounter}`;
}
