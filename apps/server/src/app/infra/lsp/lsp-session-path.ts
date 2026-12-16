import { realpathSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { LSP_RUN_ROOT_GUIDANCE } from 'harnesys/lsp';

export function realpathOrSelf(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return target;
  }
}

export function resolveSessionPath(
  filePath: string,
  projectRoot: string,
  allowedRoots: string[],
): string {
  const abs = isAbsolute(filePath) ? resolve(filePath) : resolve(projectRoot, filePath);
  const candidates = new Set([abs]);
  try {
    candidates.add(realpathSync(abs));
  } catch {}
  for (const root of [projectRoot, ...allowedRoots]) {
    for (const candidate of candidates) {
      if (candidate === root || candidate.startsWith(`${root}${sep}`)) {
        return abs;
      }
    }
  }
  throw new Error(
    `path outside project: ${filePath} (this language server is rooted at ${projectRoot}; ${LSP_RUN_ROOT_GUIDANCE})`,
  );
}
