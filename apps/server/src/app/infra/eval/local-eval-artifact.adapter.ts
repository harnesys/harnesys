import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  type EvalArtifactCollectInput,
  EvalArtifactCollectorPort,
  type EvalArtifactManifest,
  type EvalArtifactManifestFile,
  type EvalArtifactManifestRow,
} from '../../domain/eval/eval-artifact.port.ts';
import {
  EVAL_MAX_ARTIFACT_TEXT_BYTES,
  EVAL_MAX_ARTIFACT_TOTAL_BYTES,
} from '../../domain/eval/eval-lab-policy.ts';
import { redactCliText, sanitizeCliErrorText } from './cli-text-redaction.ts';
import type { EvalWorkspaceBaselineEntry } from './eval-sandbox-roots.ts';
import { unifiedDiffForFile } from './eval-unified-diff.ts';
import {
  type EvalBoundedText,
  type EvalWorkspaceScannedFile,
  readTextFileBounded,
  scanWorkspaceFiles,
  sha256Hex,
  truncateUtf8Bytes,
} from './eval-workspace-files.ts';
import { readWorkspaceBaseline } from './local-eval-workspace.adapter.ts';

interface BaselineSource {
  baseline: Record<string, EvalWorkspaceBaselineEntry>;
  initialArtifacts: Map<string, EvalArtifactManifestEntry>;
}

interface EvalArtifactManifestEntry {
  contentText: string | null;
  truncated: boolean;
}

function baselineFromInitial(
  initial: EvalArtifactManifest,
): Map<string, EvalArtifactManifestEntry> {
  const result = new Map<string, EvalArtifactManifestEntry>();
  for (const row of initial.artifacts) {
    if (row.kind === 'file' && row.contentText !== null) {
      result.set(row.path, { contentText: row.contentText, truncated: row.truncated });
    }
  }
  return result;
}

function baselineEntryFor(
  path: string,
  source: BaselineSource,
): EvalWorkspaceBaselineEntry | undefined {
  const markerEntry = source.baseline[path];
  if (markerEntry !== undefined) {
    return markerEntry;
  }
  const initial = source.initialArtifacts.get(path);
  if (initial === undefined || initial.contentText === null) {
    return undefined;
  }
  return { content: initial.contentText, truncated: initial.truncated };
}

interface PatchBuildResult {
  text: string;
  truncated: boolean;
}

async function buildFilePatch(
  filePath: string,
  current: EvalWorkspaceScannedFile | undefined,
  initial: EvalArtifactManifestFile | undefined,
  source: BaselineSource,
  logger: Logger,
): Promise<PatchBuildResult | null> {
  if (current !== undefined && initial !== undefined && current.sha256 === initial.sha256) {
    return null;
  }
  const baseline = baselineEntryFor(filePath, source);
  if (current === undefined) {
    if (initial === undefined || baseline === undefined) {
      return null;
    }
    const diff = unifiedDiffForFile(filePath, null, baseline.content, '');
    return { text: diff, truncated: baseline.truncated };
  }
  let read: EvalBoundedText;
  try {
    read = await readTextFileBounded(current.absolutePath, EVAL_MAX_ARTIFACT_TEXT_BYTES);
  } catch (error) {
    logger.warn(
      {
        path: filePath,
        error: sanitizeCliErrorText(error instanceof Error ? error.message : String(error)),
      },
      'eval artifact file read failed',
    );
    return null;
  }
  if (read.binary) {
    return null;
  }
  const oldText = baseline?.content ?? '';
  const oldPath = initial !== undefined ? filePath : null;
  const diff = unifiedDiffForFile(oldPath, filePath, oldText, read.text);
  const baselineMissing = initial !== undefined && baseline === undefined;
  return {
    text: diff,
    truncated: read.truncated || baseline?.truncated === true || baselineMissing,
  };
}

@Injectable()
export class LocalEvalArtifactAdapter extends EvalArtifactCollectorPort {
  constructor(@Inject(Logger) logger: Logger) {
    super();
    this.logger = logger.child('local-eval-artifact');
  }

  private readonly logger: Logger;

  override async collect(input: EvalArtifactCollectInput): Promise<EvalArtifactManifest> {
    if (input.workspaceDir === null) {
      return emptyCollectedManifest();
    }
    try {
      const scanned = await scanWorkspaceFiles(input.workspaceDir, (relativePath, error) => {
        this.logger.warn(
          {
            path: relativePath,
            error: sanitizeCliErrorText(error instanceof Error ? error.message : String(error)),
          },
          'eval artifact scan failed',
        );
      });
      const manifestFiles: EvalArtifactManifestFile[] = scanned.map((file) => ({
        path: file.path,
        sha256: file.sha256,
        sizeBytes: file.sizeBytes,
        executable: file.executable,
      }));
      const currentByPath = new Map(scanned.map((file) => [file.path, file] as const));
      const initialByPath = new Map(
        input.initialManifest.files.map((file) => [file.path, file] as const),
      );
      const baselineSource: BaselineSource = {
        baseline: await readWorkspaceBaseline(input.workspaceDir),
        initialArtifacts: baselineFromInitial(input.initialManifest),
      };
      const paths = new Set<string>([...currentByPath.keys(), ...initialByPath.keys()]);
      const sortedPaths = [...paths].sort((left, right) => left.localeCompare(right));
      const patchParts: string[] = [];
      let patchTruncated = false;
      for (const filePath of sortedPaths) {
        const patch = await buildFilePatch(
          filePath,
          currentByPath.get(filePath),
          initialByPath.get(filePath),
          baselineSource,
          this.logger,
        );
        if (patch === null) {
          continue;
        }
        if (patch.text.length > 0) {
          patchParts.push(patch.text);
        }
        if (patch.truncated) {
          patchTruncated = true;
        }
      }
      return buildCollectedManifest(manifestFiles, patchParts, patchTruncated);
    } catch (error) {
      this.logger.warn(
        { error: sanitizeCliErrorText(error instanceof Error ? error.message : String(error)) },
        'eval artifact collection failed',
      );
      return emptyCollectedManifest();
    }
  }
}

function emptyCollectedManifest(): EvalArtifactManifest {
  return { files: [], artifacts: [] };
}

function buildCollectedManifest(
  files: EvalArtifactManifestFile[],
  patchParts: readonly string[],
  patchTruncated: boolean,
): EvalArtifactManifest {
  const manifestJson = JSON.stringify(files);
  const manifestBytes = Buffer.byteLength(manifestJson, 'utf8');
  const manifestBound = truncateUtf8Bytes(
    manifestJson,
    Math.min(EVAL_MAX_ARTIFACT_TEXT_BYTES, EVAL_MAX_ARTIFACT_TOTAL_BYTES),
  );
  const remainingTotal =
    EVAL_MAX_ARTIFACT_TOTAL_BYTES - Buffer.byteLength(manifestBound.text, 'utf8');
  const artifacts: EvalArtifactManifestRow[] = [
    {
      kind: 'manifest',
      path: 'manifest.json',
      sha256: sha256Hex(manifestJson),
      sizeBytes: manifestBytes,
      contentText: manifestBound.text,
      truncated: manifestBound.truncated,
    },
  ];
  const rawPatch = patchParts.join('');
  if (rawPatch.length > 0) {
    const redactedPatch = redactCliText(rawPatch);
    const patchBytes = Buffer.byteLength(redactedPatch, 'utf8');
    const patchBound = truncateUtf8Bytes(
      redactedPatch,
      Math.min(EVAL_MAX_ARTIFACT_TEXT_BYTES, Math.max(0, remainingTotal)),
    );
    artifacts.push({
      kind: 'patch',
      path: 'changes.patch',
      sha256: sha256Hex(redactedPatch),
      sizeBytes: patchBytes,
      contentText: patchBound.text,
      truncated: patchTruncated || patchBound.truncated,
    });
  }
  return { files, artifacts };
}
