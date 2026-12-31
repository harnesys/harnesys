import { describe, expect, test } from 'bun:test';
import { type BranchActionContext, buildBranchActions } from './branch-actions';
import { localRef, remoteRef, tagRef } from './branch-tree';

function ids(ref: Parameters<typeof buildBranchActions>[0], ctx: BranchActionContext): string[] {
  return buildBranchActions(ref, ctx).flatMap((group) => group.items.map((item) => item.id));
}

function action(
  ref: Parameters<typeof buildBranchActions>[0],
  ctx: BranchActionContext,
  id: string,
) {
  return buildBranchActions(ref, ctx)
    .flatMap((group) => group.items)
    .find((item) => item.id === id);
}

const base: BranchActionContext = {
  currentBranch: 'main',
  hasRemote: true,
  checkoutBlocked: false,
  elsewherePath: null,
  pending: false,
};

describe('branch-actions', () => {
  test('current local branch exposes update, push, tracked submenu and disables delete', () => {
    const ref = localRef({
      name: 'main',
      current: true,
      upstream: 'origin/main',
      ahead: 3,
    });
    const list = ids(ref, base);
    expect(list).toEqual([
      'new-branch',
      'diff-working',
      'new-worktree',
      'update',
      'push',
      'tracked-branch',
      'rename',
      'delete',
    ]);
    expect(action(ref, base, 'delete')?.disabled).toBe(true);
    expect(action(ref, base, 'tracked-branch')?.submenu?.key).toBe('remote:origin/main');
  });

  test('other local branch exposes checkout, compare, rebase, merge and delete', () => {
    const ref = localRef({ name: 'feat/x', current: false, upstream: 'origin/feat/x' });
    const list = ids(ref, base);
    expect(list).toContain('checkout');
    expect(list).toContain('checkout-rebase');
    expect(list).toContain('checkout-update');
    expect(list).toContain('compare');
    expect(list).toContain('rebase-onto');
    expect(list).toContain('merge-into-current');
    expect(action(ref, base, 'delete')?.disabled).toBeUndefined();
    expect(action(ref, { ...base, elsewherePath: '/tmp/wt' }, 'checkout')?.disabled).toBe(true);
  });

  test('remote branches expose pull actions and tags expose push to origin', () => {
    const remote = remoteRef('origin', { name: 'feat/x', current: false });
    expect(ids(remote, base)).toEqual([
      'checkout',
      'new-branch',
      'checkout-rebase',
      'compare',
      'diff-working',
      'rebase-onto',
      'merge-into-current',
      'new-worktree',
      'pull-rebase',
      'pull-merge',
      'delete',
    ]);
    const tag = tagRef({ name: 'v1.0.0' });
    expect(action(tag, base, 'push-tag')?.label).toBe('Push to origin');
    expect(action(tag, { ...base, hasRemote: false }, 'push-tag')?.disabled).toBe(true);
  });
});
