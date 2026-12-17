import { lstat, realpath, rmdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { workspaceProtectedRoots } from '../../application/threads/resolve-run-environment.ts';
import type { EvalArtifactManifest } from '../../domain/eval/eval-artifact.port.ts';
import { EvalWorkspaceValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  EVAL_MAX_ARTIFACT_TEXT_BYTES,
  EVAL_MAX_ARTIFACT_TOTAL_BYTES,
} from '../../domain/eval/eval-lab-policy.ts';
import { assertCaseWorkspaceValid } from '../../domain/eval/eval-suite.ts';
import {
  type EvalWorkspaceHandle,
  EvalWorkspacePort,
  type EvalWorkspacePrepareInput,
} from '../../domain/eval/eval-workspace.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { assertFolderAllowed } from '../../domain/thread/run-environment.ts';
import {
  type EvalOwnerMarker,
  type EvalWorkspaceBaselineEntry,
  ensureEvalSandboxDir,
  readEvalOwnerMarker,
  removeEvalSandboxDir,
  writeEvalOwnerMarker,
} from './eval-sandbox-roots.ts';
import {
  copyWorkspaceDirectory,
  type EvalWorkspaceScannedFile,
  readTextFileBounded,
  scanWorkspaceFiles,
  truncateUtf8Bytes,
  writeFixtureFiles,
} from './eval-workspace-files.ts';

async function cleanupWorkspaceDir(home: string, benchId: string, trialId: string): Promise<void> {
  await removeEvalSandboxDir(home, 'workspaces', [benchId, trialId]);
  await rmdir(join(home, 'eval', 'workspaces', benchId)).catch(() => undefined);
}

function protectedFolderSource(layout: HostFsLayoutPort, orgId: string, path: string): string {
  if (!isAbsolute(path)) {
    throw new EvalWorkspaceValidation('workspace_ref_path_invalid');
  }
  try {
    assertFolderAllowed(workspaceProtectedRoots(layout, orgId), path);
  } catch {
    throw new EvalWorkspaceValidation('workspace_ref_protected_root');
  }
  return path;
}

async function resolveFolderSource(
  layout: HostFsLayoutPort,
  orgId: string,
  path: string,
): Promise<string> {
  protectedFolderSource(layout, orgId, path);
  const info = await lstat(path).catch(() => null);
  if (info === null || info.isSymbolicLink() || !info.isDirectory()) {
    throw new EvalWorkspaceValidation('workspace_ref_unavailable');
  }
  const real = await realpath(path);
  try {
    assertFolderAllowed(workspaceProtectedRoots(layout, orgId), real);
  } catch {
    throw new EvalWorkspaceValidation('workspace_ref_protected_root');
  }
  return real;
}

async function buildBaseline(
  files: readonly EvalWorkspaceScannedFile[],
): Promise<Record<string, EvalWorkspaceBaselineEntry>> {
  const baseline: Record<string, EvalWorkspaceBaselineEntry> = {};
  let totalBytes = 0;
  for (const file of files) {
    if (totalBytes >= EVAL_MAX_ARTIFACT_TOTAL_BYTES) {
      break;
    }
    const read = await readTextFileBounded(file.absolutePath, EVAL_MAX_ARTIFACT_TEXT_BYTES);
    if (read.binary) {
      continue;
    }
    const remaining = EVAL_MAX_ARTIFACT_TOTAL_BYTES - totalBytes;
    const bounded = truncateUtf8Bytes(read.text, Math.min(EVAL_MAX_ARTIFACT_TEXT_BYTES, remaining));
    baseline[file.path] = {
      content: bounded.text,
      truncated: read.truncated || bounded.truncated,
    };
    totalBytes += Buffer.byteLength(bounded.text, 'utf8');
  }
  return baseline;
}

@Injectable()
export class LocalEvalWorkspaceAdapter extends EvalWorkspacePort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  override async prepare(input: EvalWorkspacePrepareInput): Promise<EvalWorkspaceHandle> {
    const workspace = assertCaseWorkspaceValid(input.workspace);
    const home = this.layout.home();
    await ensureEvalSandboxDir(home, 'workspaces', [input.benchId]);
    await removeEvalSandboxDir(home, 'workspaces', [input.benchId, input.trialId]);
    const cwd = await ensureEvalSandboxDir(home, 'workspaces', [input.benchId, input.trialId]);
    try {
      if (workspace.kind === 'fixture') {
        await writeFixtureFiles(cwd, workspace.files);
      } else if (workspace.kind === 'workspaceRef') {
        if (workspace.ref.kind !== 'folder') {
          throw new EvalWorkspaceValidation('workspace_ref_unsupported', {
            kind: workspace.ref.kind,
          });
        }
        const source = await resolveFolderSource(this.layout, input.orgId, workspace.ref.path);
        await copyWorkspaceDirectory(source, cwd);
      }
      const scanned = await scanWorkspaceFiles(cwd);
      const baseline = await buildBaseline(scanned);
      const marker: EvalOwnerMarker = {
        pid: process.pid,
        createdAt: new Date().toISOString(),
        kind: 'workspaces',
        orgId: input.orgId,
        benchId: input.benchId,
        trialId: input.trialId,
        baseline,
      };
      await writeEvalOwnerMarker(cwd, marker);
      const initialManifest: EvalArtifactManifest = {
        files: scanned.map((file) => ({
          path: file.path,
          sha256: file.sha256,
          sizeBytes: file.sizeBytes,
          executable: file.executable,
        })),
        artifacts: [],
      };
      let cleaned = false;
      return {
        cwd,
        workspaceRef: { kind: 'folder', path: cwd },
        initialManifest,
        cleanup: async () => {
          if (cleaned) {
            return;
          }
          cleaned = true;
          await cleanupWorkspaceDir(home, input.benchId, input.trialId);
        },
      };
    } catch (error) {
      await cleanupWorkspaceDir(home, input.benchId, input.trialId).catch(() => undefined);
      throw error;
    }
  }
}

export async function readWorkspaceBaseline(
  workspaceDir: string,
): Promise<Record<string, EvalWorkspaceBaselineEntry>> {
  const marker = await readEvalOwnerMarker(workspaceDir);
  return marker?.baseline ?? {};
}
