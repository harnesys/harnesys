import { createHash } from 'node:crypto';
import type { EvalCaseWorkspace, EvalEventFrame, EvalTrialArtifact } from '@harnesys/contracts';
import type {
  EvalArtifactManifest,
  EvalArtifactManifestFile,
  EvalArtifactManifestRow,
} from '../../domain/eval/eval-artifact.port.ts';
import type { EvalToolTimelineEntry } from '../../domain/eval/eval-grader.port.ts';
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
