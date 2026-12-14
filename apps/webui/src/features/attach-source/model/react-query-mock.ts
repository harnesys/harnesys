import { mock } from 'bun:test';

const actual = await import('@tanstack/react-query');

export const invalidateQueries = mock(async () => undefined);

mock.module('@tanstack/react-query', () => ({
  ...actual,
  useMutation: (options: unknown) => options,
  useQueryClient: () => ({ invalidateQueries }),
}));
