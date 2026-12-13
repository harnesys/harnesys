import type { SessionEvent } from '@harnesys/studio-shared';
import type {
  FeedChunk,
  FeedItem,
  FeedRun,
  FeedRunTerminal,
  FeedSegment,
  ToolAskEvent,
  ToolCallDone,
  ToolCallOpen,
  ToolEventPair,
} from './feed-types';

export type ReasoningEvent = SessionEvent & { type: 'reasoning-delta' };
export type TextDeltaEvent = SessionEvent & { type: 'text-delta' };
export type UsageEvent = SessionEvent & { type: 'model.usage' };
export type CompactionAnchorEvent = SessionEvent & { type: 'compaction' };
export type CompactionProgressEvent = SessionEvent & { type: 'compaction.progress' };
export type AskEvent = ToolAskEvent;

export type ChunkDraftKind =
  | 'reasoning'
  | 'tools'
  | 'text'
  | 'ask'
  | 'source'
  | 'file'
  | 'guard'
  | 'hook'
  | 'spawn';

export interface ChunkDraft {
  kind: ChunkDraftKind;
  key: string;
  event?: SessionEvent;
  reasoning?: ReasoningEvent[];
  pairs?: PairDraft[];
  dirty: boolean;
  published: FeedChunk | null;
}
export interface ItemDraft {
  group: boolean;
  key: string;
  chunks: ChunkDraft[];
  dirty: boolean;
  published: FeedItem | null;
}
export interface PairDraft {
  key: string;
  call: ToolCallOpen;
  result?: ToolCallDone;
  ask?: AskEvent;
  dirty: boolean;
  published: ToolEventPair | null;
}
export interface SegmentDraft {
  kind: 'user' | 'text' | 'compaction' | 'handoff' | 'placement' | 'memory' | 'activity';
  key: string;
  data: FeedSegment;
  items: ItemDraft[];
  reasoningBuffer: ReasoningEvent[];
  toolsBuffer: PairDraft[];
  groupChunks: ChunkDraft[];
  askByCall: Map<string, AskEvent>;
  askItemByCall: Map<string, ItemDraft>;
  chunkOrdinal: number;
  itemOrdinal: number;
  eventCount: number;
  dirty: boolean;
  published: FeedSegment | null;
}
export interface RunDraft {
  id: string | null;
  runId: string | undefined;
  error: string | null;
  terminal: FeedRunTerminal | null;
  firstIndex: number;
  firstThreadSeq: number | null;
  lastThreadSeq: number | null;
  events: SessionEvent[];
  segments: SegmentDraft[];
  segmentOrdinal: number;
  pairs: Map<string, PairDraft>;
  hasInFlight: boolean;
  liveReasoningText: string;
  liveReasoningTail: ChunkDraft | null;
  lastUsageReasoningText: string | null;
  published: FeedRun | null;
}

export function pushSegment(run: RunDraft, data: FeedSegment): void {
  data.key = `s${run.segmentOrdinal}`;
  run.segmentOrdinal += 1;
  run.segments.push({
    kind: data.kind,
    key: data.key,
    data,
    items: [],
    reasoningBuffer: [],
    toolsBuffer: [],
    groupChunks: [],
    askByCall: new Map(),
    askItemByCall: new Map(),
    chunkOrdinal: 0,
    itemOrdinal: 0,
    eventCount: 1,
    dirty: true,
    published: null,
  });
}
