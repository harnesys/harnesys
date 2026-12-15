import { useProjects } from '@/entities/project';
import { type FileRef, fileRefPath } from '@/features/open-file';

export function resolveFileDisplayPath(
  rootPath: string | null | undefined,
  sourceName: string | undefined,
  relativePath: string,
  inWorktree = false,
): string {
  const relative = relativePath.replace(/^[\\/]+/, '');
  if (rootPath && !inWorktree) {
    const separator = rootPath.includes('\\') && !rootPath.includes('/') ? '\\' : '/';
    const base = rootPath.replace(/[\\/]+$/, '');
    const path = relative.split(/[\\/]/).join(separator);
    return `${base}${separator}${path}`;
  }
  if (sourceName) {
    const base = sourceName.replace(/[\\/]+$/, '');
    return `${base}/${relative}`;
  }
  return relativePath;
}

export function useFileDisplayPath(target: FileRef): string {
  const projects = useProjects().data;
  const path = fileRefPath(target);
  if (target.source !== 'project') {
    return path;
  }
  const project = projects?.find((item) => item.id === target.projectId);
  return resolveFileDisplayPath(project?.path, project?.name, path, Boolean(target.worktreeId));
}
