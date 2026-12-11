import type { GitCheckedOutBranch } from '../../../../domain/source/source-driver.port.ts';

export function parseWorktreePorcelain(out: string): GitCheckedOutBranch[] {
  const entries: GitCheckedOutBranch[] = [];
  let current: GitCheckedOutBranch | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (current) {
        entries.push(current);
      }
      current = { path: line.slice('worktree '.length).trim(), branch: null, head: null };
      continue;
    }
    if (current) {
      applyWorktreeLine(current, line);
    }
  }
  if (current) {
    entries.push(current);
  }
  return entries;
}

function applyWorktreeLine(entry: GitCheckedOutBranch, line: string): void {
  if (line.startsWith('HEAD ')) {
    entry.head = line.slice('HEAD '.length).trim() || null;
    return;
  }
  if (line.startsWith('branch ')) {
    const ref = line.slice('branch '.length).trim();
    entry.branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref;
  }
}
