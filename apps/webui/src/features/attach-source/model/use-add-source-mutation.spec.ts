import { describe, expect, mock, test } from 'bun:test';
import type { Source } from '@harnesys/contracts';
import { invalidateQueries } from './react-query-mock.ts';
import { useAddSourceMutation } from './use-add-source-mutation.ts';

describe('useAddSourceMutation', () => {
  test('runs onAdded before onResolved and invalidates the source list', async () => {
    const order: string[] = [];
    const hooks = {
      onFailed: mock(() => undefined),
      onReset: mock(() => {
        order.push('reset');
      }),
      onAdded: mock(async () => {
        order.push('added');
      }),
      onResolved: mock(() => {
        order.push('resolved');
      }),
    };
    const mutation: { onSuccess: (source: Source) => Promise<void> } = useAddSourceMutation(
      'org-1',
      hooks,
    ) as never;

    await mutation.onSuccess({ path: '/repo/source' } as Source);

    expect(order).toEqual(['reset', 'added', 'resolved']);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['projects'] });
  });
});
