import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '@/shared/api';
import { ThreadLoadFallback } from './thread-load-fallback';

describe('ThreadLoadFallback error, missing, and loading states', () => {
  test('renders error state with Retry button for non-404 failures instead of infinite Loading…', () => {
    const errorMarkup = renderToStaticMarkup(
      <ThreadLoadFallback
        isMissing={false}
        isError={true}
        error={new ApiError(500, 'Upstream failure')}
        onRetry={() => {}}
      />,
    );
    expect(errorMarkup).toContain('data-testid="ide-thread-error"');
    expect(errorMarkup).toContain('Upstream failure');
    expect(errorMarkup).toContain('data-testid="ide-thread-retry"');
    expect(errorMarkup).not.toContain('data-testid="ide-thread-loading"');

    const missingMarkup = renderToStaticMarkup(
      <ThreadLoadFallback
        isMissing={true}
        isError={true}
        error={new ApiError(404, 'Not found')}
        onRetry={() => {}}
      />,
    );
    expect(missingMarkup).toContain('data-testid="ide-thread-missing"');

    const loadingMarkup = renderToStaticMarkup(
      <ThreadLoadFallback isMissing={false} isError={false} error={null} onRetry={() => {}} />,
    );
    expect(loadingMarkup).toContain('data-testid="ide-thread-loading"');
  });
});
