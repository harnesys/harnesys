import { describe, expect, test } from 'bun:test';
import type { WidgetDoc } from './doc.ts';
import { checkWidgetDoc } from './widget-doc-check.ts';
import type { WidgetDocIssue } from './widget-doc-issue.ts';

const ORG_ID = 'acme';

interface DocFixture {
  [key: string]: unknown;
}

function compositeDoc(): DocFixture {
  return {
    schemaVersion: 1,
    title: 'Approvals',
    state: { filter: 'open' },
    sources: [{ kind: 'orgApi', id: 'approvals', path: '/orgs/acme/approvals' }],
    derived: { open: { fn: 'count', args: [{ ref: 'sources.approvals.items' }] } },
    items: [
      {
        id: 'approve',
        primitive: 'button',
        rect: { x: 0, y: 0, w: 96, h: 32 },
        props: { label: 'Approve' },
        bindings: { label: { ref: 'state.filter' } },
        on: {
          click: [
            {
              type: 'callApi',
              method: 'POST',
              path: { tpl: '/orgs/acme/approvals/{{row.id}}/decide' },
            },
            { type: 'refetchSource', sourceId: 'approvals' },
          ],
        },
      },
      {
        id: 'total',
        primitive: 'metric',
        rect: { x: 96, y: 0, w: 96, h: 64 },
        props: { label: 'Open' },
        bindings: { value: { ref: 'derived.open' } },
        on: {},
      },
    ],
  };
}

function validate(doc: DocFixture): WidgetDoc {
  const result = checkWidgetDoc(ORG_ID, doc);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.issues));
  }
  return result.doc;
}

function issuesOf(doc: DocFixture): WidgetDocIssue[] {
  const result = checkWidgetDoc(ORG_ID, doc);
  return result.ok ? [] : result.issues.map(({ path, message }) => ({ path, message }));
}

function firstIssue(doc: DocFixture): WidgetDocIssue {
  const issues = issuesOf(doc);
  expect(issues.length).toBeGreaterThan(0);
  const issue = issues[0];
  if (issue === undefined) {
    throw new Error('expected a guard issue');
  }
  return issue;
}

function singleItem(doc: DocFixture, item: Record<string, unknown>): DocFixture {
  return { ...doc, derived: {}, items: [item] };
}

function buttonItem(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 'action',
    primitive: 'button',
    rect: { x: 0, y: 0, w: 96, h: 32 },
    props: { label: 'Run' },
    bindings: {},
    on: {},
    ...overrides,
  };
}

describe('checkWidgetDoc', () => {
  test('valid composite doc parses, defaults and passes every invariant', () => {
    const parsed = validate(compositeDoc());
    expect(parsed.derived.open).toEqual({
      fn: 'count',
      args: [{ ref: 'sources.approvals.items' }],
    });
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]?.on.click).toBeDefined();
  });

  test('unknown event is reported against the item event key', () => {
    const doc = singleItem(compositeDoc(), buttonItem({ on: { submit: [] } }));
    expect(firstIssue(doc)).toEqual({
      path: 'items[0].on.submit',
      message: 'unknown event for button',
    });
  });

  test('invalid primitive props are reported with the prop path', () => {
    const doc = singleItem(compositeDoc(), buttonItem({ props: { label: 5 } }));
    expect(firstIssue(doc).path).toBe('items[0].props.label');
  });

  test('unknown binding root is reported against the binding prop', () => {
    const doc = singleItem(
      compositeDoc(),
      buttonItem({ bindings: { label: { ref: 'nowhere.path' } } }),
    );
    expect(firstIssue(doc)).toEqual({
      path: 'items[0].bindings.label',
      message: 'unknown binding root "nowhere"',
    });
  });

  test('derived cycle is rejected with the participating keys', () => {
    const doc = {
      ...compositeDoc(),
      items: [],
      derived: { a: { ref: 'derived.b' }, b: { ref: 'derived.a' } },
    };
    expect(firstIssue(doc)).toEqual({
      path: 'derived.a',
      message: 'derived cycle: a -> b -> a',
    });
  });

  test('unknown top-level keys are rejected instead of dropped', () => {
    const doc = { ...compositeDoc(), derivedPending: null };
    expect(issuesOf(doc).length).toBeGreaterThan(0);
  });

  test('a where call with an unknown comparison op is rejected', () => {
    const doc = singleItem(
      compositeDoc(),
      buttonItem({
        bindings: {
          label: {
            fn: 'where',
            args: [{ ref: 'sources.approvals.items' }, 'status', 'equal', 'open'],
          },
        },
      }),
    );
    expect(firstIssue(doc).message).toContain('fn "where" expects a comparison op');
  });

  test('a where comparison without a value is rejected', () => {
    const doc = singleItem(
      compositeDoc(),
      buttonItem({
        bindings: {
          label: {
            fn: 'where',
            args: [{ ref: 'sources.approvals.items' }, 'status', 'eq'],
          },
        },
      }),
    );
    expect(firstIssue(doc).message).toContain('expects a comparison value');
  });

  test('arithmetic and date calls pass validation in derived values and source query', () => {
    const doc = {
      ...compositeDoc(),
      sources: [
        ...(compositeDoc().sources as Record<string, unknown>[]),
        {
          kind: 'orgApi',
          id: 'usage',
          path: '/orgs/acme/usage',
          query: {
            from: { fn: 'startOf', args: [{ fn: 'now', args: [] }, 'day'] },
            to: { fn: 'now', args: [] },
          },
        },
      ],
      derived: {
        ...(compositeDoc().derived as Record<string, unknown>),
        avgCost: {
          fn: 'div',
          args: [{ ref: 'sources.usage.totals.costUsd' }, { ref: 'sources.usage.totals.runs' }],
        },
      },
    };
    expect(validate(doc).derived.avgCost).toEqual({
      fn: 'div',
      args: [{ ref: 'sources.usage.totals.costUsd' }, { ref: 'sources.usage.totals.runs' }],
    });
  });

  test('fully dynamic callApi path is rejected because the org is unverifiable', () => {
    const doc = singleItem(
      compositeDoc(),
      buttonItem({
        on: {
          click: { type: 'callApi', method: 'POST', path: { ref: 'state.target' } },
        },
      }),
    );
    expect(firstIssue(doc)).toEqual({
      path: 'items[0].on.click.path',
      message: 'callApi path is a ref: the target org cannot be verified statically',
    });
  });
});
