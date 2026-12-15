import { realpath } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { PreviewPathInvalidException } from '../../domain/preview/preview.error.ts';
import { isPathWithin } from '../../domain/preview/preview-path.ts';
import {
  PreviewRootResolverPort,
  type StaticPreviewRootRequest,
} from '../../domain/preview/preview-root-resolver.port.ts';

@Injectable()
export class PreviewRootAdapter extends PreviewRootResolverPort {
  async resolveStaticRoot(request: StaticPreviewRootRequest): Promise<string> {
    const projectReal = await resolveRealPath(
      request.projectRoot,
      'Preview project root is not accessible',
    );
    if (request.relativePath === '') {
      return projectReal;
    }
    const candidate = resolve(projectReal, dirname(request.relativePath));
    if (!isPathWithin(projectReal, candidate)) {
      throw new PreviewPathInvalidException('Preview path escapes the project root');
    }
    const targetReal = await resolveRealPath(candidate, 'Preview path is not accessible');
    if (!isPathWithin(projectReal, targetReal)) {
      throw new PreviewPathInvalidException('Preview path escapes the project root');
    }
    return targetReal;
  }
}

async function resolveRealPath(path: string, message: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    throw new PreviewPathInvalidException(message);
  }
}
