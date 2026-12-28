import { describe, expect, test } from 'bun:test';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SurfaceErrorBoundary, SurfaceErrorFallback } from './error-boundary';

function findElement(
  node: ReactNode,
  match: (props: Record<string, unknown>) => boolean,
): ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child as ReactNode, match);
      if (found) {
        return found;
      }
    }
    return null;
  }
  if (!isValidElement(node)) {
    return null;
  }
  const props = node.props as Record<string, unknown>;
  if (match(props)) {
    return node;
  }
  return findElement(props.children as ReactNode, match);
}

describe('SurfaceErrorBoundary', () => {
  test('captures thrown errors via getDerivedStateFromError and isolates failure from healthy sibling', () => {
    const failedBoundary = new SurfaceErrorBoundary({
      surface: 'Tab',
      resetKey: 'tab-1',
      children: <div>Tab 1</div>,
    });
    failedBoundary.state = SurfaceErrorBoundary.getDerivedStateFromError(
      new Error('Tab render explosion'),
    );

    const healthyBoundary = new SurfaceErrorBoundary({
      surface: 'Tab',
      resetKey: 'tab-2',
      children: <div data-testid="healthy-sibling">Healthy tab content</div>,
    });

    const combinedHtml = renderToStaticMarkup(
      <div>
        {failedBoundary.render()}
        {healthyBoundary.render()}
      </div>,
    );

    expect(combinedHtml).toContain('data-testid="surface-error-boundary"');
    expect(combinedHtml).toContain('Tab encountered an error');
    expect(combinedHtml).toContain('Tab render explosion');
    expect(combinedHtml).toContain('data-testid="healthy-sibling"');
    expect(combinedHtml).toContain('Healthy tab content');
  });

  test('clears captured error automatically when resetKey changes', () => {
    const boundary = new SurfaceErrorBoundary({
      surface: 'Settings',
      resetKey: 'org-1:usage',
      children: <div>Recovered pane</div>,
    });
    boundary.state = SurfaceErrorBoundary.getDerivedStateFromError(new Error('Chart crashed'));
    boundary.setState = (update: unknown) => {
      if (typeof update === 'function') {
        boundary.state = {
          ...boundary.state,
          ...(update as (prev: typeof boundary.state) => Partial<typeof boundary.state>)(
            boundary.state,
          ),
        };
      } else {
        boundary.state = {
          ...boundary.state,
          ...(update as Partial<typeof boundary.state>),
        };
      }
    };

    boundary.componentDidUpdate({
      surface: 'Settings',
      resetKey: 'org-1:general',
      children: <div>Old pane</div>,
    });

    expect(boundary.state.error).toBeNull();
    expect(renderToStaticMarkup(boundary.render())).toContain('Recovered pane');
  });

  test('supports Retry, Back to desk, and Close tab recovery actions', () => {
    let retried = 0;
    let backed = 0;
    let closed = 0;
    const boundary = new SurfaceErrorBoundary({
      surface: 'Tab',
      onRetry: () => {
        retried += 1;
      },
      onBackToDesk: () => {
        backed += 1;
      },
      onCloseTab: () => {
        closed += 1;
      },
      children: <div>Normal content</div>,
    });
    boundary.state = SurfaceErrorBoundary.getDerivedStateFromError(new Error('Boom'));
    boundary.setState = (update: unknown) => {
      boundary.state = {
        ...boundary.state,
        ...(update as Partial<typeof boundary.state>),
      };
    };

    const rendered = boundary.render();
    expect(isValidElement(rendered)).toBe(true);
    const props = (rendered as ReactElement<Record<string, unknown>>).props;
    const tree = SurfaceErrorFallback({
      surface: props.surface as string,
      message: props.message as string,
      onRetry: props.onRetry as () => void,
      onBackToDesk: props.onBackToDesk as () => void,
      onCloseTab: props.onCloseTab as () => void,
    });

    const retryBtn = findElement(tree, (p) => p['data-testid'] === 'surface-error-retry');
    const backBtn = findElement(tree, (p) => p['data-testid'] === 'surface-error-back-to-desk');
    const closeBtn = findElement(tree, (p) => p['data-testid'] === 'surface-error-close-tab');
    expect(retryBtn).not.toBeNull();
    expect(backBtn).not.toBeNull();
    expect(closeBtn).not.toBeNull();

    (backBtn?.props as { onClick?: () => void } | undefined)?.onClick?.();
    (closeBtn?.props as { onClick?: () => void } | undefined)?.onClick?.();
    (retryBtn?.props as { onClick?: () => void } | undefined)?.onClick?.();

    expect(backed).toBe(1);
    expect(closed).toBe(1);
    expect(retried).toBe(1);
    expect(boundary.state.error).toBeNull();
  });
});
