import type { GitBranch, GitRemoteBranches, GitTag } from '@harnesys/studio-shared';

export type BranchRef =
  | { key: string; kind: 'local'; name: string; branch: GitBranch }
  | { key: string; kind: 'remote'; remote: string; name: string; fullName: string }
  | { key: string; kind: 'tag'; name: string };

export interface RefTreeItem<T> {
  key: string;
  name: string;
  rowKey: string;
  value: T;
  pin?: boolean;
}

export type RefTreeNode<T> =
  | {
      kind: 'folder';
      id: string;
      name: string;
      children: RefTreeNode<T>[];
    }
  | {
      kind: 'leaf';
      id: string;
      rowKey: string;
      name: string;
      fullName: string;
      pin: boolean;
      value: T;
    };

export function localRef(branch: GitBranch): BranchRef {
  return { key: `local:${branch.name}`, kind: 'local', name: branch.name, branch };
}

export function remoteRef(remote: string, branch: GitBranch): BranchRef {
  const fullName = `${remote}/${branch.name}`;
  return { key: `remote:${fullName}`, kind: 'remote', remote, name: branch.name, fullName };
}

export function tagRef(tag: GitTag): BranchRef {
  return { key: `tag:${tag.name}`, kind: 'tag', name: tag.name };
}

export function refLabel(ref: BranchRef): string {
  if (ref.kind === 'remote') {
    return ref.fullName;
  }
  return ref.name;
}

export function refsEqual(a: BranchRef | null, b: BranchRef | null): boolean {
  return a !== null && b !== null && a.key === b.key;
}

export function buildRefTree<T>(
  prefix: string,
  items: readonly RefTreeItem<T>[],
): RefTreeNode<T>[] {
  const root: RefTreeNode<T>[] = [];
  const folderMap = new Map<string, Extract<RefTreeNode<T>, { kind: 'folder' }>>();
  for (const item of items) {
    const segments = item.name.split('/').filter(Boolean);
    if (segments.length === 0) {
      continue;
    }
    let siblings = root;
    let path = '';
    for (let index = 0; index < segments.length - 1; index += 1) {
      const segment = segments[index] ?? '';
      path = path ? `${path}/${segment}` : segment;
      const folderId = `${prefix}:folder:${path}`;
      let folder = folderMap.get(folderId);
      if (!folder) {
        folder = { kind: 'folder', id: folderId, name: segment, children: [] };
        folderMap.set(folderId, folder);
        siblings.push(folder);
      }
      siblings = folder.children;
    }
    const name = segments[segments.length - 1] ?? item.name;
    siblings.push({
      kind: 'leaf',
      id: `${prefix}:leaf:${item.rowKey}`,
      rowKey: item.rowKey,
      name,
      fullName: item.name,
      pin: item.pin === true,
      value: item.value,
    });
  }
  sortNodes(root);
  return root;
}

function sortNodes<T>(nodes: RefTreeNode<T>[]): void {
  nodes.sort((a, b) => {
    const aPin = a.kind === 'leaf' && a.pin ? 1 : 0;
    const bPin = b.kind === 'leaf' && b.pin ? 1 : 0;
    if (aPin !== bPin) {
      return bPin - aPin;
    }
    const byName = a.name.localeCompare(b.name);
    if (byName !== 0) {
      return byName;
    }
    if (a.kind !== b.kind) {
      return a.kind === 'folder' ? -1 : 1;
    }
    return 0;
  });
  for (const node of nodes) {
    if (node.kind === 'folder') {
      sortNodes(node.children);
    }
  }
}

export function visibleLocalRefs(
  local: readonly GitBranch[],
  recent: readonly GitBranch[],
  query: string,
): { local: GitBranch[]; recent: GitBranch[]; tree: RefTreeNode<BranchRef>[] } {
  const normalized = query.trim().toLowerCase();
  const matches = (branch: GitBranch) =>
    !normalized || branch.name.toLowerCase().includes(normalized);
  const current = local.find((branch) => branch.current) ?? null;
  const filteredLocal = local.filter(matches);
  const filteredRecent = recent.filter(matches);
  const tree = buildRefTree(
    'local',
    filteredLocal.map((branch) => ({
      key: branch.name,
      name: branch.name,
      rowKey: `local:${branch.name}`,
      value: localRef(branch),
      pin: branch.name === current?.name,
    })),
  );
  return { local: filteredLocal, recent: filteredRecent, tree };
}

export function visibleRemoteRefs(
  remotes: readonly GitRemoteBranches[],
  query: string,
  currentUpstream: string | null,
): { remotes: { remote: string; tree: RefTreeNode<BranchRef>[] }[] } {
  const normalized = query.trim().toLowerCase();
  const result: { remote: string; tree: RefTreeNode<BranchRef>[] }[] = [];
  for (const remote of remotes) {
    const filtered = remote.branches.filter((branch) => {
      const full = `${remote.name}/${branch.name}`;
      return !normalized || full.toLowerCase().includes(normalized);
    });
    if (filtered.length === 0) {
      continue;
    }
    const tree = buildRefTree(
      `remote:${remote.name}`,
      filtered.map((branch) => {
        const fullName = `${remote.name}/${branch.name}`;
        return {
          key: fullName,
          name: branch.name,
          rowKey: `remote:${fullName}`,
          value: remoteRef(remote.name, branch),
          pin: fullName === currentUpstream,
        };
      }),
    );
    result.push({ remote: remote.name, tree });
  }
  return { remotes: result };
}

export function visibleTagTree(tags: readonly GitTag[], query: string): RefTreeNode<BranchRef>[] {
  const normalized = query.trim().toLowerCase();
  const filtered = tags.filter((tag) => !normalized || tag.name.toLowerCase().includes(normalized));
  return buildRefTree(
    'tags',
    filtered.map((tag) => ({
      key: tag.name,
      name: tag.name,
      rowKey: `tags:${tag.name}`,
      value: tagRef(tag),
    })),
  );
}

export function splitRemoteRef(ref: string): { remote: string; branch: string } | null {
  const trimmed = ref.trim();
  if (!trimmed.startsWith('refs/remotes/')) {
    const slash = trimmed.indexOf('/');
    if (slash <= 0 || slash === trimmed.length - 1) {
      return null;
    }
    return { remote: trimmed.slice(0, slash), branch: trimmed.slice(slash + 1) };
  }
  const rest = trimmed.slice('refs/remotes/'.length);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) {
    return null;
  }
  return { remote: rest.slice(0, slash), branch: rest.slice(slash + 1) };
}
