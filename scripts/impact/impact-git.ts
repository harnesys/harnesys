export interface GitBlob {
  readonly path: string;
  readonly sha: string;
}

export interface GitChange {
  readonly path: string;
  readonly oldPath?: string;
  readonly status: string;
}

const run = (args: readonly string[], stdin?: Uint8Array) => {
  const result = Bun.spawnSync(['git', ...args], { cwd: process.cwd(), stdin });
  return {
    ok: result.exitCode === 0,
    stdout: Buffer.from(result.stdout),
    stderr: result.stderr.toString(),
  };
};

export const gitText = (args: readonly string[]) => {
  const result = run(args);
  if (!result.ok) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout.toString('utf8');
};

export const listTree = (revision: string): GitBlob[] => {
  const output = gitText(['ls-tree', '-r', revision]);
  const blobs: GitBlob[] = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const tab = line.indexOf('\t');
    if (tab === -1) {
      continue;
    }
    const meta = line.slice(0, tab).split(' ');
    if (meta[1] !== 'blob') {
      continue;
    }
    blobs.push({ sha: meta[2] ?? '', path: line.slice(tab + 1) });
  }
  return blobs;
};

const parseBatch = (buffer: Buffer, count: number): string[] => {
  const texts: string[] = [];
  let position = 0;
  for (let index = 0; index < count; index += 1) {
    const newline = buffer.indexOf(10, position);
    if (newline === -1) {
      break;
    }
    const header = buffer.toString('utf8', position, newline);
    position = newline + 1;
    if (header.endsWith(' missing') || header.endsWith(' ambiguous')) {
      texts.push('');
      continue;
    }
    const size = Number(header.split(' ')[2]);
    if (!Number.isFinite(size)) {
      texts.push('');
      continue;
    }
    texts.push(buffer.toString('utf8', position, position + size));
    position += size + 1;
  }
  return texts;
};

export const readBlobs = (revision: string, blobs: readonly GitBlob[]): Map<string, string> => {
  const out = new Map<string, string>();
  if (blobs.length === 0) {
    return out;
  }
  const request = blobs.map((blob) => `${revision}:${blob.path}`).join('\n');
  const result = run(['cat-file', '--batch'], Buffer.from(request));
  if (!result.ok) {
    throw new Error(`git cat-file failed: ${result.stderr}`);
  }
  const texts = parseBatch(result.stdout, blobs.length);
  blobs.forEach((blob, index) => {
    out.set(blob.path, texts[index] ?? '');
  });
  return out;
};

export const changedBetween = (from: string, to: string): GitChange[] => {
  const output = gitText(['diff', '--name-status', '-M', from, to]);
  const changes: GitChange[] = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const [status, first, second] = line.split('\t');
    if (!status || !first) {
      continue;
    }
    if (status.startsWith('R') && second) {
      changes.push({ path: second, oldPath: first, status: 'R' });
    } else {
      changes.push({ path: first, status: status.charAt(0) });
    }
  }
  return changes;
};

export const recentCommits = (count: number): Array<{ sha: string; subject: string }> => {
  const output = gitText(['log', '--no-merges', '-n', String(count), '--format=%H\t%s']);
  return output
    .split('\n')
    .filter((line) => line.includes('\t'))
    .map((line) => {
      const tab = line.indexOf('\t');
      return { sha: line.slice(0, tab), subject: line.slice(tab + 1) };
    });
};

export const parentOf = (sha: string): string | undefined => {
  const result = run(['rev-parse', '--verify', `${sha}^`]);
  return result.ok ? result.stdout.toString('utf8').trim() : undefined;
};
