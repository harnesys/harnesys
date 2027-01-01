import path from 'node:path';
import { DEFAULT_PATH_BLOCKLIST } from '../../adapters/actions/constants.ts';
import { fileAccessGate, resolveFileTargetAsync } from '../../adapters/actions/file-guard.ts';
import type { FilesOptions } from '../../adapters/actions/files-options.ts';
import { firstBlockingPattern } from '../../adapters/actions/path-blocklist.ts';
import { readFileBytesAsync } from '../../application/attachment-reader.ts';
import { attachmentToolResultOf } from '../../application/attachment-result.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { ThreadAttachmentPort } from '../../ports/thread-attachments.ts';
import type { ThreadFileLinkPort, ThreadFileLinkRecord } from '../../ports/thread-file-links.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { CWD_PATH_HINT } from './path-hint.ts';

export interface AttachFilePorts {
  attachments: ThreadAttachmentPort;
  links: ThreadFileLinkPort;
  resolveScope: () => CapabilityScope;
}

function linkOf(record: ThreadFileLinkRecord) {
  return record.source === 'thread'
    ? { source: 'thread', threadId: record.threadId, path: record.path }
    : {
        source: 'project',
        sourcePath: record.sourcePath,
        worktreePath: record.worktreePath,
        path: record.path,
      };
}

const attachPath = (input: unknown): string | undefined => (input as { path?: string }).path;

export function attachFileTool(ports: AttachFilePorts, options: FilesOptions = {}): ToolDefinition {
  const blocklist = options.blocklist ?? DEFAULT_PATH_BLOCKLIST;
  return tool('attach_file', {
    group: 'files',
    description: `Attach a file to your reply so the user opens it straight from the chat. ${CWD_PATH_HINT} Gated by file-read access. mode "copy" (default) snapshots the bytes as a thread attachment — use it for generated deliverables (reports, images, exports). mode "link" references an existing file in place without copying (thread dir or a connected source/worktree): pass sourcePath (absolute source root from source_list or sources action "list") and worktreePath (absolute worktree path, when the file lives in a worktree); the chip follows the file, so if it is later moved or deleted the link no longer opens — copy anything that must survive. Files elsewhere are not linkable. Optional name overrides the displayed file name.`,
    operations: ['fs.read'],
    sideEffect: 'write',
    input: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Relative to the current working directory (see the `<working-directory>` context note); absolute only for files outside it',
        },
        sourcePath: {
          type: 'string',
          description: 'Absolute source root for mode "link" when the file lives in a source',
        },
        worktreePath: {
          type: 'string',
          description: 'Absolute worktree path for mode "link" when the file lives in a worktree',
        },
        name: { type: 'string', description: 'Optional display name override' },
        mode: { type: 'string', enum: ['copy', 'link'] },
      },
      required: ['path'],
    },
    gate: fileAccessGate('read', attachPath),
    pathTargets: [attachPath],
    async execute(input, ctx) {
      const parsed = input as {
        path: string;
        name?: string;
        mode?: 'copy' | 'link';
        sourcePath?: string;
        worktreePath?: string;
      };
      const mode = parsed.mode ?? 'copy';
      const absolute = await resolveFileTargetAsync(ctx, parsed.path, 'read', options);
      const blocking = firstBlockingPattern(absolute, blocklist);
      if (blocking) {
        throw new Error(`Path is blocked (${blocking}): ${parsed.path}`);
      }
      const scope = ports.resolveScope();
      if (mode === 'link') {
        const record = await ports.links.link(scope, {
          path: absolute,
          ...(parsed.sourcePath !== undefined ? { sourcePath: parsed.sourcePath } : {}),
          ...(parsed.worktreePath !== undefined ? { worktreePath: parsed.worktreePath } : {}),
        });
        return {
          ok: true,
          path: absolute,
          name: parsed.name ?? record.name,
          mediaType: record.mediaType,
          kind: record.kind,
          sizeBytes: record.sizeBytes,
          link: linkOf(record),
        };
      }
      const { bytes, mediaType } = await readFileBytesAsync(absolute);
      const record = await ports.attachments.put(scope, {
        name: parsed.name ?? path.basename(absolute),
        bytes,
        ...(mediaType !== undefined ? { mediaType } : {}),
      });
      return attachmentToolResultOf(record, {
        threadDir: ctx.paths.threadDir,
        runRoot: ctx.cwd,
      });
    },
  });
}
