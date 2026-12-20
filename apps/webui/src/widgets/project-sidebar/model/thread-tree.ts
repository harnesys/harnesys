import type { Thread } from '@/entities/thread';
import { compareThreadOrder } from './thread-order';
export interface ThreadTreeNode {
  thread: Thread;
  children: ThreadTreeNode[];
}
export function buildThreadTree(
  threads: Thread[],
  isActive?: (thread: Thread) => boolean,
): ThreadTreeNode[] {
  const visible = threads.filter((thread) => thread.kind !== 'workflow');
  const byId = new Map<string, ThreadTreeNode>(
    visible.map((thread) => [thread.id, { thread, children: [] }]),
  );
  const roots: ThreadTreeNode[] = [];
  for (const node of byId.values()) {
    const parent = node.thread.parentThreadId ? byId.get(node.thread.parentThreadId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  for (const node of byId.values()) {
    node.children.sort((a, b) =>
      (a.thread.createdAt ?? a.thread.updatedAt).localeCompare(
        b.thread.createdAt ?? b.thread.updatedAt,
      ),
    );
  }
  roots.sort((a, b) => compareThreadOrder(a.thread, b.thread, isActive));
  return roots;
}
export function countSubtree(node: ThreadTreeNode): number {
  return node.children.reduce((sum, child) => sum + countSubtree(child), 1);
}
export function subtreeHas(node: ThreadTreeNode, threadId: string): boolean {
  if (node.thread.id === threadId) {
    return true;
  }
  return node.children.some((child) => subtreeHas(child, threadId));
}
