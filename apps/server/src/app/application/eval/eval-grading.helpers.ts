import { createHash } from 'node:crypto';
import type {
  EvalCaseWorkspace,
  EvalEventFrame,
  EvalStreamEvent,
  EvalTrialArtifact,
} from '@harnesys/contracts';
import type {
  EvalArtifactManifest,
  EvalArtifactManifestFile,
  EvalArtifactManifestRow,
} from '../../domain/eval/eval-artifact.port.ts';
import type { EvalRunError } from '../../domain/eval/eval-events.ts';
import type {
  EvalMemoryFact,
  EvalMemorySnapshot,
  EvalMemoryTurnSnapshot,
  EvalToolTimelineEntry,
} from '../../domain/eval/eval-grader.port.ts';
import {
  EVAL_MAX_JUDGE_PATCH_CHARS,
  EVAL_MAX_JUDGE_TIMELINE_ENTRIES,
} from '../../domain/eval/eval-lab-policy.ts';
import { EVAL_EVENT_REPLAY_PAGE } from '../../domain/eval/eval-policy.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';

export function initialManifestForWorkspace(workspace: EvalCaseWorkspace): EvalArtifactManifest {
  if (workspace.kind !== 'fixture') {
    return { files: [], artifacts: [] };
  }
  const files: EvalArtifactManifestFile[] = workspace.files.map((file) => ({
    path: file.path,
    sha256: createHash('sha256').update(file.content, 'utf8').digest('hex'),
    sizeBytes: new TextEncoder().encode(file.content).length,
    executable: file.executable === true,
  }));
  return { files, artifacts: [] };
}

function parseManifestFiles(contentText: string): EvalArtifactManifestFile[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contentText);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const files: EvalArtifactManifestFile[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    if (
      !('path' in item) ||
      typeof item.path !== 'string' ||
      !('sha256' in item) ||
      typeof item.sha256 !== 'string' ||
      !('sizeBytes' in item) ||
      typeof item.sizeBytes !== 'number' ||
      !('executable' in item) ||
      typeof item.executable !== 'boolean'
    ) {
      continue;
    }
    files.push({
      path: item.path,
      sha256: item.sha256,
      sizeBytes: item.sizeBytes,
      executable: item.executable,
    });
  }
  return files;
}

export function collectedManifestFromArtifacts(
  rows: readonly EvalTrialArtifact[],
): EvalArtifactManifest {
  const files: EvalArtifactManifestFile[] = [];
  for (const row of rows) {
    if (row.kind === 'manifest' && row.contentText !== null) {
      files.push(...parseManifestFiles(row.contentText));
    } else if (row.kind === 'file') {
      files.push({
        path: row.path,
        sha256: row.sha256,
        sizeBytes: row.sizeBytes,
        executable: false,
      });
    }
  }
  const artifacts: EvalArtifactManifestRow[] = rows.map((row) => ({
    kind: row.kind,
    path: row.path,
    sha256: row.sha256,
    sizeBytes: row.sizeBytes,
    contentText: row.contentText,
    truncated: row.truncated,
  }));
  return { files, artifacts };
}

export function artifactPatchOf(manifest: EvalArtifactManifest): string | null {
  const parts: string[] = [];
  for (const row of manifest.artifacts) {
    if (row.kind === 'patch' && row.contentText !== null) {
      parts.push(row.contentText);
    }
  }
  if (parts.length === 0) {
    return null;
  }
  return parts.join('\n').slice(0, EVAL_MAX_JUDGE_PATCH_CHARS);
}

function appendTimelineFrame(
  timeline: EvalToolTimelineEntry[],
  frame: EvalEventFrame,
  runId: string,
): boolean {
  if (frame.runId !== runId || frame.event.type !== 'tool.completed') {
    return false;
  }
  timeline.push({
    name: frame.event.name,
    ok: frame.event.ok,
    error: frame.event.error ?? null,
  });
  return timeline.length >= EVAL_MAX_JUDGE_TIMELINE_ENTRIES;
}

function advanceTimelineCursor(page: readonly EvalEventFrame[], cursor: number): number {
  let next = cursor;
  for (const frame of page) {
    if (frame.seq > next) {
      next = frame.seq;
    }
  }
  return next;
}

const MEMORY_CONTEXT_KINDS = new Set(['memory_semantic', 'memory_pin']);

/** Agent-visible non-memory context blocks (profile, team, system notes), latest per kind. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: event-page scan mirrors the timeline loader
export async function loadEvalRunAgentContext(
  repository: EvalRepositoryPort,
  orgId: string,
  benchId: string,
  runId: string,
): Promise<string[]> {
  const byKind = new Map<string, string>();
  let cursor = 0;
  for (;;) {
    const page = await repository.listEventsAfter(orgId, benchId, cursor, EVAL_EVENT_REPLAY_PAGE);
    if (page.length === 0) {
      break;
    }
    for (const frame of page) {
      if (frame.seq <= cursor || frame.runId !== runId) {
        continue;
      }
      const event = frame.event;
      if (
        event.type === 'context' &&
        !MEMORY_CONTEXT_KINDS.has(event.kind) &&
        event.text.trim().length > 0
      ) {
        byKind.set(event.kind, event.text);
      }
    }
    const nextCursor = advanceTimelineCursor(page, cursor);
    if (nextCursor === cursor || page.length < EVAL_EVENT_REPLAY_PAGE) {
      break;
    }
    cursor = nextCursor;
  }
  return [...byKind.values()];
}

export async function loadEvalRunTimeline(
  repository: EvalRepositoryPort,
  orgId: string,
  benchId: string,
  runId: string,
): Promise<EvalToolTimelineEntry[]> {
  const timeline: EvalToolTimelineEntry[] = [];
  let cursor = 0;
  while (timeline.length < EVAL_MAX_JUDGE_TIMELINE_ENTRIES) {
    const page = await repository.listEventsAfter(orgId, benchId, cursor, EVAL_EVENT_REPLAY_PAGE);
    if (page.length === 0) {
      break;
    }
    const nextCursor = advanceTimelineCursor(page, cursor);
    for (const frame of page) {
      if (frame.seq > cursor && appendTimelineFrame(timeline, frame, runId)) {
        break;
      }
    }
    if (
      timeline.length >= EVAL_MAX_JUDGE_TIMELINE_ENTRIES ||
      nextCursor === cursor ||
      page.length < EVAL_EVENT_REPLAY_PAGE
    ) {
      break;
    }
    cursor = nextCursor;
  }
  return timeline;
}

export function projectEvalMemorySnapshot(
  frames: readonly EvalEventFrame[],
  runId: string,
): EvalMemorySnapshot | null {
  const runFrames = frames.filter((frame) => frame.runId === runId);
  if (
    runFrames.some(
      (frame) => frame.event.type === 'run.notice' && frame.event.code === 'memory_snapshot_failed',
    )
  ) {
    return null;
  }
  const snapshots = runFrames
    .filter((frame) => frame.event.type === 'memory.snapshot')
    .sort((left, right) => left.seq - right.seq);
  if (snapshots.length === 0) {
    return null;
  }
  const turns = new Map<number, EvalMemoryTurnSnapshot>();
  let finalEvent: Extract<EvalStreamEvent, { type: 'memory.snapshot' }> | null = null;
  let lastEvent: Extract<EvalStreamEvent, { type: 'memory.snapshot' }> | null = null;
  for (const frame of snapshots) {
    const event = frame.event;
    if (event.type !== 'memory.snapshot') {
      continue;
    }
    lastEvent = event;
    const facts = event.facts.map((fact) => ({
      text: fact.text,
      scope: fact.scope,
      ...(fact.key === undefined ? {} : { key: fact.key }),
    })) satisfies EvalMemoryFact[];
    if (event.afterTurn === undefined) {
      finalEvent = event;
      continue;
    }
    turns.set(event.afterTurn, { afterTurn: event.afterTurn, facts });
  }
  const chosen = finalEvent ?? lastEvent;
  if (chosen === null) {
    return null;
  }
  const finalFacts =
    finalEvent === null
      ? (turns.get(Math.max(...turns.keys()))?.facts ?? [])
      : finalEvent.facts.map((fact) => ({
          text: fact.text,
          scope: fact.scope,
          ...(fact.key === undefined ? {} : { key: fact.key }),
        }));
  const turnSnapshots = [...turns.values()].sort((left, right) => left.afterTurn - right.afterTurn);
  return {
    capturedAt: chosen.capturedAt,
    facts: finalFacts,
    ...(turnSnapshots.length === 0 ? {} : { turnSnapshots }),
  };
}

export async function loadEvalRunMemorySnapshot(
  repository: EvalRepositoryPort,
  orgId: string,
  benchId: string,
  runId: string,
): Promise<EvalMemorySnapshot | null> {
  const events: EvalEventFrame[] = [];
  let cursor = 0;
  for (;;) {
    const page = await repository.listEventsAfter(orgId, benchId, cursor, EVAL_EVENT_REPLAY_PAGE);
    if (page.length === 0) {
      break;
    }
    let nextCursor = cursor;
    for (const frame of page) {
      if (frame.seq <= cursor) {
        continue;
      }
      nextCursor = Math.max(nextCursor, frame.seq);
      events.push(frame);
    }
    if (nextCursor === cursor || page.length < EVAL_EVENT_REPLAY_PAGE) {
      break;
    }
    cursor = nextCursor;
  }
  return projectEvalMemorySnapshot(events, runId);
}

export function isBudgetExceededRunState(state: {
  status: string;
  finalText: string | null;
  error: Pick<EvalRunError, 'code'> | null | undefined;
}): boolean {
  return (
    (state.status === 'cancelled' || state.status === 'failed') &&
    state.error?.code === 'budget_exceeded' &&
    state.finalText !== null
  );
}

export function isGradeableEvalRun(state: {
  status: string;
  finalText: string | null;
  error: Pick<EvalRunError, 'code'> | null | undefined;
}): boolean {
  return state.status === 'completed' || isBudgetExceededRunState(state);
}

export function errorReason(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('details' in error)) {
    return null;
  }
  const details = error.details;
  if (typeof details !== 'object' || details === null || !('reason' in details)) {
    return null;
  }
  return typeof details.reason === 'string' ? details.reason : null;
}

export function isJudgeUnavailableError(error: unknown): boolean {
  return errorReason(error) === 'judge_unavailable';
}
