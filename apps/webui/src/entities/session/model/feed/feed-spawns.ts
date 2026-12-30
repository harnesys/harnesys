import { isMemoryUsagePurpose } from '@harnesys/contracts';
import { type SessionEvent, threadWakeView } from '@harnesys/studio-shared';
import { stableEventKey } from '../event-keys';
import {
  RUN_TERMINAL_EVENT_TYPES,
  type SpawnInfo,
  type SpawnSeenAt,
  type SpawnStatus,
  type SpawnToolChip,
  type SpawnToolPhase,
  type SpawnToolStat,
} from './feed-types';

const LAST_ACTIVITY_MAX = 60;
const RECENT_TOOLS_MAX = 4;

interface SpawnDraft {
  info: SpawnInfo;
  deltaId: string | undefined;
  deltaText: string;
  reasoningId: string | undefined;
  reasoningText: string;
  dirty: boolean;
  published: SpawnInfo | null;
}

export interface SpawnFold {
  spawnIds: Set<string>;
  drafts: Map<string, SpawnDraft>;
  /** Statuses seen before their spawn marker; applied once the marker arrives. */
  settled: Map<string, SpawnStatus>;
  published: SpawnInfo[];
}

export function createSpawnFold(): SpawnFold {
  return { spawnIds: new Set(), drafts: new Map(), settled: new Map(), published: [] };
}

function emptyToolStat(): SpawnToolStat {
  return { requested: 0, completed: 0, failed: 0 };
}

function seenOr(
  prev: number | undefined,
  seenAt: SpawnSeenAt | undefined,
  ev: SessionEvent,
): number | undefined {
  if (seenAt === undefined) {
    return prev;
  }
  const key = stableEventKey(ev);
  if (key === undefined) {
    return prev;
  }
  return seenAt[key] ?? prev;
}

export function spawnTaskText(input: unknown): string | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input === 'string') {
    return input ? input : undefined;
  }
  if (typeof input === 'object') {
    const msgs = (input as Record<string, unknown>).messages;
    if (Array.isArray(msgs) && msgs.length > 0) {
      const first = msgs[0];
      if (first && typeof first === 'object') {
        const content = (first as { content?: unknown }).content;
        if (typeof content === 'string') {
          return content ? content : undefined;
        }
      }
    }
  }
  try {
    const json = JSON.stringify(input);
    return json ? json : undefined;
  } catch {
    return undefined;
  }
}

function truncateActivity(text: string): string {
  if (text.length <= LAST_ACTIVITY_MAX) {
    return text;
  }
  return Array.from(text).slice(0, LAST_ACTIVITY_MAX).join('');
}

function isToolPhase(phase: string): phase is SpawnToolPhase {
  return phase === 'requested' || phase === 'completed' || phase === 'failed';
}

export function spawnProcess(
  fold: SpawnFold,
  ev: SessionEvent,
  seenAt: SpawnSeenAt | undefined,
): void {
  if (ev.type === 'agent.spawned') {
    fold.spawnIds.add(ev.spawnId);
    const settledStatus = fold.settled.get(ev.spawnId);
    fold.settled.delete(ev.spawnId);
    const taskText = spawnTaskText(ev.taskInput);
    const key = stableEventKey(ev);
    const seen = key === undefined ? undefined : seenAt?.[key];
    fold.drafts.set(ev.spawnId, {
      info: {
        spawnId: ev.spawnId,
        agentId: ev.agentId,
        ...(ev.agentName !== undefined ? { agentName: ev.agentName } : {}),
        status: settledStatus ?? 'running',
        lastActivity: '',
        ...(taskText !== undefined ? { taskText } : {}),
        toolStats: {},
        recentTools: [],
        steps: 0,
        tokens: 0,
        ...(ev.quotaSteps !== undefined ? { quotaSteps: ev.quotaSteps } : {}),
        ...(ev.quotaTokens !== undefined ? { quotaTokens: ev.quotaTokens } : {}),
        ...(ev.workspace !== undefined ? { workspace: ev.workspace } : {}),
        ...(ev.delegated === true ? { delegated: true } : {}),
        ...(seen !== undefined ? { spawnedAt: seen, lastSeenAt: seen } : {}),
      },
      deltaId: undefined,
      deltaText: '',
      reasoningId: undefined,
      reasoningText: '',
      dirty: true,
      published: null,
    });
    return;
  }
  if (ev.type === 'agent.completed' || ev.type === 'agent.failed') {
    const status = ev.type === 'agent.completed' ? 'done' : 'failed';
    const draft = fold.drafts.get(ev.spawnId);
    if (draft) {
      draft.info.status = status;
      draft.info.lastSeenAt = seenOr(draft.info.lastSeenAt, seenAt, ev);
      draft.dirty = true;
    } else {
      // A child may settle before its spawn marker is persisted or replayed.
      fold.settled.set(ev.spawnId, status);
    }
    return;
  }
  const childRunId = typeof ev.runId === 'string' ? ev.runId : undefined;
  if (childRunId !== undefined) {
    settleSpawn(fold, childRunId, ev, seenAt);
  }
}

function reportSpawnStatus(status: string): SpawnStatus | undefined {
  if (status === 'finished') {
    return 'done';
  }
  if (status === 'failed' || status === 'stopped') {
    return 'failed';
  }
  return undefined;
}

function reportSpawnIdOf(
  code: string,
  fields: readonly { label: string; value: string }[],
): string {
  const trimmed = code.trim();
  if (trimmed) {
    return trimmed;
  }
  const threadField = fields.find(
    (field) => field.label.trim().toLowerCase() === 'thread' && field.value.trim() !== '',
  );
  return threadField?.value.trim() ?? '';
}

export function spawnSettleFromReport(
  fold: SpawnFold,
  ev: SessionEvent,
  seenAt: SpawnSeenAt | undefined,
): boolean {
  if (ev.type !== 'user') {
    return false;
  }
  const view = threadWakeView(ev.text, ev.origin);
  if (view === null || view.kind !== 'background') {
    return false;
  }
  const spawnId = reportSpawnIdOf(view.code, view.fields);
  if (!spawnId) {
    return false;
  }
  const status = reportSpawnStatus(view.status);
  if (status === undefined) {
    return false;
  }
  const draft = fold.drafts.get(spawnId);
  if (draft === undefined) {
    fold.settled.set(spawnId, status);
    return false;
  }
  if (draft.info.status !== 'running') {
    return false;
  }
  draft.info.status = status;
  draft.info.lastSeenAt = seenOr(draft.info.lastSeenAt, seenAt, ev);
  draft.dirty = true;
  return true;
}

function settleSpawn(
  fold: SpawnFold,
  runId: string,
  ev: SessionEvent,
  seenAt: SpawnSeenAt | undefined,
): boolean {
  const draft = fold.drafts.get(runId);
  if (ev.type === 'run.resumed') {
    if (!draft) {
      return false;
    }
    draft.info.status = 'running';
    draft.info.lastSeenAt = seenOr(draft.info.lastSeenAt, seenAt, ev);
    draft.dirty = true;
    return true;
  }
  if (!RUN_TERMINAL_EVENT_TYPES.has(ev.type)) {
    return false;
  }
  if (draft && draft.info.status === 'running') {
    draft.info.status = ev.type === 'done' || ev.type === 'run.completed' ? 'done' : 'failed';
    draft.info.lastSeenAt = seenOr(draft.info.lastSeenAt, seenAt, ev);
    draft.dirty = true;
  }
  return true;
}

function applyToolEvent(
  owner: SpawnDraft,
  ev: SessionEvent & {
    type: 'tool';
    name: string;
    phase: string;
  },
): void {
  owner.deltaId = undefined;
  owner.deltaText = '';
  owner.info.lastActivity = ev.name;
  if (!isToolPhase(ev.phase)) {
    return;
  }
  const stat = owner.info.toolStats[ev.name] ?? emptyToolStat();
  if (ev.phase === 'requested') {
    owner.info.toolStats[ev.name] = { ...stat, requested: stat.requested + 1 };
  } else if (ev.phase === 'completed') {
    owner.info.toolStats[ev.name] = { ...stat, completed: stat.completed + 1 };
  } else {
    owner.info.toolStats[ev.name] = { ...stat, failed: stat.failed + 1 };
  }
  owner.info.recentTools = [...owner.info.recentTools, { name: ev.name, phase: ev.phase }].slice(
    -RECENT_TOOLS_MAX,
  );
  if (ev.phase === 'requested') {
    owner.info.steps += 1;
  }
}

function applyUsagePreview(owner: SpawnDraft, ev: SessionEvent & { type: 'model.usage' }): void {
  if (isMemoryUsagePurpose(ev.purpose) || typeof ev.text !== 'string' || ev.text === '') {
    return;
  }
  if (owner.deltaText !== '' && !ev.text.startsWith(owner.deltaText)) {
    return;
  }
  owner.deltaText = ev.text;
  owner.deltaId = undefined;
  owner.info.preview = ev.text;
}

export function spawnProcessOwned(
  fold: SpawnFold,
  ev: SessionEvent,
  ownerRunId: string,
  seenAt: SpawnSeenAt | undefined,
): void {
  const owner = fold.drafts.get(ownerRunId);
  if (!owner) {
    return;
  }
  if (settleSpawn(fold, ownerRunId, ev, seenAt)) {
    return;
  }
  owner.info.lastSeenAt = seenOr(owner.info.lastSeenAt, seenAt, ev);
  if (ev.type === 'text-delta') {
    const continues = ev.id !== undefined && ev.id === owner.deltaId && owner.deltaText !== '';
    owner.deltaText = continues ? owner.deltaText + ev.text : ev.text;
    if (!continues) {
      owner.info.steps += 1;
    }
    owner.deltaId = ev.id;
    owner.info.lastActivity = truncateActivity(owner.deltaText);
    owner.info.preview = owner.deltaText;
  } else if (ev.type === 'reasoning-delta') {
    const continues =
      ev.id !== undefined && ev.id === owner.reasoningId && owner.reasoningText !== '';
    owner.reasoningText = continues ? owner.reasoningText + ev.text : ev.text;
    owner.reasoningId = ev.id;
    owner.info.preview = owner.reasoningText;
  } else if (ev.type === 'tool') {
    applyToolEvent(owner, ev);
  } else if (ev.type === 'model.usage') {
    applyUsagePreview(owner, ev);
    owner.info.tokens += ev.usage.promptTokens + ev.usage.generatedTokens;
  }
  owner.dirty = true;
}

export function spawnSnapshot(fold: SpawnFold): SpawnInfo[] {
  let changed = fold.drafts.size !== fold.published.length;
  const out: SpawnInfo[] = [];
  for (const draft of fold.drafts.values()) {
    if (!draft.dirty && draft.published) {
      out.push(draft.published);
      continue;
    }
    const info = draft.info;
    const snapshot: SpawnInfo = {
      ...info,
      toolStats: { ...info.toolStats },
      recentTools: info.recentTools.map((chip: SpawnToolChip) => ({ ...chip })),
    };
    draft.published = snapshot;
    draft.dirty = false;
    out.push(snapshot);
    changed = true;
  }
  if (changed) {
    fold.published = out;
    return out;
  }
  return fold.published;
}
