import type { GitFileStatus } from '@harnesys/studio-shared';
import { useEffect, useRef, useState } from 'react';
import type { FileEntry } from './source-control';

export function useCommitSelection(files: FileEntry[]) {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const previousStatuses = useRef<Map<string, GitFileStatus>>(new Map());
  useEffect(() => {
    const previous = previousStatuses.current;
    const next = new Set(excluded);
    let changed = false;
    for (const file of files) {
      if (!previous.has(file.path)) {
        if (file.status === 'untracked') {
          next.add(file.path);
          changed = true;
        }
      } else if (previous.get(file.path) === 'untracked' && file.status !== 'untracked') {
        if (next.delete(file.path)) {
          changed = true;
        }
      }
    }
    previousStatuses.current = new Map(files.map((file) => [file.path, file.status]));
    if (changed) {
      setExcluded(next);
    }
  }, [files, excluded]);
  const checkedPaths = new Set(
    files.filter((file) => !excluded.has(file.path)).map((file) => file.path),
  );
  const toggleChecked = (path: string) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };
  const toggleAll = (checked: boolean) => {
    setExcluded(checked ? new Set() : new Set(files.map((file) => file.path)));
  };
  return { checkedPaths, toggleChecked, toggleAll };
}
