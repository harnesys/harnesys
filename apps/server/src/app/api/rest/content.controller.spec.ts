import { describe, expect, test } from 'bun:test';
import type { BrixEnv } from '@harnesys/brix';
import type { ContentImportBody, ContentImportResponse } from '@harnesys/contracts';
import { Hono } from 'hono';
import type { CopyPathsUseCase } from '../../application/content/copy-paths.use-case.ts';
import type { DownloadPathUseCase } from '../../application/content/download-path.use-case.ts';
import type { DuplicatePathUseCase } from '../../application/content/duplicate-path.use-case.ts';
import type {
  ImportPathsInput,
  ImportPathsUseCase,
} from '../../application/content/import-paths.use-case.ts';
import type { ListTreeUseCase } from '../../application/content/list-tree.use-case.ts';
import type { MkdirUseCase } from '../../application/content/mkdir.use-case.ts';
import type { MovePathsUseCase } from '../../application/content/move-paths.use-case.ts';
import type { ReadFileUseCase } from '../../application/content/read-file.use-case.ts';
import type { RemovePathUseCase } from '../../application/content/remove-path.use-case.ts';
import type { RevealPathUseCase } from '../../application/content/reveal-path.use-case.ts';
import type { StatPathUseCase } from '../../application/content/stat-path.use-case.ts';
import type { WriteFileUseCase } from '../../application/content/write-file.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ContentController } from './content.controller.ts';

const BODY: ContentImportBody = {
  items: [{ fromAbs: '/tmp/sample.txt', toRel: 'sample.txt' }],
};

const ADMIN_PRINCIPAL: UserPrincipal = {
  kind: 'user',
  userId: 'user-1',
  orgId: 'org-1',
  capabilities: ['source.read', 'source.write', 'host.promote'],
  isHostAdmin: true,
};

function createController(recorded: ImportPathsInput[]): ContentController {
  const importPaths: Pick<ImportPathsUseCase, 'execute'> = {
    async execute(input: ImportPathsInput): Promise<ContentImportResponse> {
      recorded.push(input);
      return { imported: input.items };
    },
  };
  return new ContentController(
    {} as ListTreeUseCase,
    {} as ReadFileUseCase,
    {} as WriteFileUseCase,
    {} as MkdirUseCase,
    {} as RemovePathUseCase,
    {} as MovePathsUseCase,
    {} as CopyPathsUseCase,
    importPaths as ImportPathsUseCase,
    {} as StatPathUseCase,
    {} as DuplicatePathUseCase,
    {} as RevealPathUseCase,
    {} as DownloadPathUseCase,
  );
}

async function invokeImport(
  controller: ContentController,
  options: { remoteAddress?: string; headers?: Record<string, string> },
): Promise<void> {
  const app = new Hono<BrixEnv>();
  app.post('/import', async (c) => {
    await controller.importFromClipboard('org-1', 'src-1', BODY, ADMIN_PRINCIPAL, c);
    return c.text('ok');
  });
  const server =
    options.remoteAddress === undefined
      ? undefined
      : {
          requestIP: () => ({
            address: options.remoteAddress ?? '',
            family: options.remoteAddress?.includes(':') ? 'IPv6' : 'IPv4',
            port: 51234,
          }),
        };
  await app.fetch(
    new Request('http://127.0.0.1:47474/import', {
      method: 'POST',
      headers: options.headers,
    }),
    server,
  );
}

describe('ContentController.importFromClipboard', () => {
  test('forwards principal and detects direct loopback without forwarded headers', async () => {
    const recorded: ImportPathsInput[] = [];
    const controller = createController(recorded);

    await invokeImport(controller, { remoteAddress: '127.0.0.1' });
    await invokeImport(controller, { remoteAddress: '::1' });
    await invokeImport(controller, {
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': '203.0.113.10' },
    });
    await invokeImport(controller, {
      remoteAddress: '127.0.0.1',
      headers: { forwarded: 'for=203.0.113.10' },
    });
    await invokeImport(controller, { remoteAddress: '198.51.100.7' });

    expect(recorded.map((entry) => entry.isLoopback)).toEqual([true, true, false, false, false]);
    for (const entry of recorded) {
      expect(entry.principal).toBe(ADMIN_PRINCIPAL);
      expect(entry.orgId).toBe('org-1');
      expect(entry.sourceId).toBe('src-1');
    }
  });
});
