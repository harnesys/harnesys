import { describe, expect, test } from 'bun:test';
import {
  childNodePathKey,
  composeSubflowStepPath,
  createExpressionContext,
  deriveExpressionContext,
  extractExpressionReferences,
  extractTemplateExpressions,
  foreachItemPathKey,
  isDescendantPathKey,
  isPathKeyWithin,
  loopIterationPathKey,
  nodePathKey,
  parallelBranchPathKey,
  parseReferencePath,
  pathKeyDepth,
  renderTemplate,
  renderTemplatesDeep,
  renderTemplateValue,
  resolveReferencePath,
  subflowDepthFromPathKey,
} from './index.ts';

describe('path keys', () => {
  test('builds stable root, item, loop and branch path keys', () => {
    const verify = { id: 'verify', type: 'agent' };
    const audit = { id: 'audit', type: 'foreach' };
    expect(nodePathKey('root', verify)).toBe('root/agent:verify');
    expect(foreachItemPathKey('root', audit, 12)).toBe('root/foreach:audit[12]');
    expect(nodePathKey('root/foreach:audit[12]', verify)).toBe(
      'root/foreach:audit[12]/agent:verify',
    );
    expect(loopIterationPathKey('root', { id: 'fix', type: 'loop' }, 3)).toBe('root/loop:fix[3]');
    expect(parallelBranchPathKey('root', { id: 'fan', type: 'parallel' }, 'left')).toBe(
      'root/parallel:fan/branch:left',
    );
    expect(childNodePathKey('root/parallel:fan/branch:left', verify)).toBe(
      'root/parallel:fan/branch:left/agent:verify',
    );
    expect(pathKeyDepth('root')).toBe(0);
    expect(pathKeyDepth('root/agent:verify')).toBe(2);
  });

  test('checks ancestor and descendant path relationships on segment boundaries', () => {
    expect(isPathKeyWithin('root/foreach:audit[12]', 'root/foreach:audit[12]/agent:verify')).toBe(
      true,
    );
    expect(isPathKeyWithin('root/foreach:audit', 'root/foreach:audit[12]/agent:verify')).toBe(true);
    expect(isDescendantPathKey('root/foreach:audit[12]', 'root/foreach:audit[120]')).toBe(false);
    expect(isDescendantPathKey('root/agent:a', 'root/agent:ab')).toBe(false);
    expect(isPathKeyWithin('root', 'root/agent:a')).toBe(true);
    expect(subflowDepthFromPathKey('root/subflow:call/agent:x/subflow:inner')).toBe(2);
    expect(subflowDepthFromPathKey(null)).toBe(0);
    expect(composeSubflowStepPath(null, 'root/subflow:call')).toBe('root/subflow:call');
    expect(composeSubflowStepPath('root/subflow:call', 'root/subflow:call')).toBe(
      'root/subflow:call/subflow:call',
    );
    expect(
      composeSubflowStepPath('root/foreach:items[0]/subflow:outer', 'root/subflow:inner'),
    ).toBe('root/foreach:items[0]/subflow:outer/subflow:inner');
    expect(
      subflowDepthFromPathKey(composeSubflowStepPath('root/subflow:call', 'root/subflow:call')),
    ).toBe(2);
  });
});

describe('reference paths and extraction', () => {
  test('parses and resolves data references without prototype traversal', () => {
    const parsed = parseReferencePath("inputs.files[0]['name']");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.path.segments).toEqual(['inputs', 'files', 0, 'name']);
    }
    const context = createExpressionContext({
      inputs: { files: [{ name: 'a.ts' }] },
      steps: { verify: { output: { ok: true } } },
    });
    expect(resolveReferencePath('inputs.files[0].name', context)).toBe('a.ts');
    expect(resolveReferencePath('steps.verify.output.ok', context)).toBe(true);
    expect(resolveReferencePath('inputs.missing', context)).toBeUndefined();
    expect(resolveReferencePath('inputs.__proto__.polluted', context)).toBeUndefined();
    expect(parseReferencePath('inputs..broken').ok).toBe(false);
    expect(parseReferencePath('').ok).toBe(false);
  });

  test('extracts member chains from expressions and ignores strings/comments', () => {
    const refs = extractExpressionReferences(
      "inputs.a + steps.verify.output.score + 'steps.ignored' /* steps.hidden */ // steps.line\n + item.x",
    );
    const raws = refs.map((ref) => ref.raw);
    expect(raws).toEqual(['inputs.a', 'steps.verify.output.score', 'item.x']);
    const dynamic = extractExpressionReferences('steps[which].output');
    expect(dynamic).toHaveLength(1);
    expect(dynamic[0]?.dynamicTail).toBe(true);
    expect(dynamic[0]?.segments).toEqual(['steps']);
  });

  test('extracts template expressions and rejects malformed templates', () => {
    const ok = extractTemplateExpressions('run {{ inputs.target }} then {{ steps.plan.output.n }}');
    expect(ok.ok).toBe(true);
    expect(ok.expressions).toEqual(['inputs.target', 'steps.plan.output.n']);
    expect(extractTemplateExpressions('prefix {{ inputs.x').ok).toBe(false);
    expect(extractTemplateExpressions('{{   }}').ok).toBe(false);
  });
});

describe('context and template rendering', () => {
  test('renders template strings and preserves raw values for whole-template bindings', () => {
    const context = createExpressionContext({
      inputs: { name: 'Ada', target: 'main' },
      steps: { plan: { output: { files: ['a', 'b'] } } },
    });
    expect(renderTemplate('Hello {{ inputs.name }} on {{ inputs.target }}', context)).toBe(
      'Hello Ada on main',
    );
    expect(renderTemplateValue('{{ steps.plan.output }}', context)).toEqual({
      files: ['a', 'b'],
    });
    expect(renderTemplateValue('{{ steps.plan.output.files }}', context)).toEqual(['a', 'b']);
    expect(
      renderTemplatesDeep(
        {
          target: '{{ inputs.target }}',
          list: ['{{ inputs.name }}', 1],
          ok: false,
          count: 0,
        },
        context,
      ),
    ).toEqual({ target: 'main', list: ['Ada', 1], ok: false, count: 0 });
  });

  test('derives nested item/iteration contexts without mutating the base', () => {
    const base = createExpressionContext({ inputs: { a: 1 }, steps: { s: { output: 2 } } });
    const withItem = deriveExpressionContext(base, {
      item: { path: 'x' },
      index: 3,
      items: [{ path: 'x' }],
    });
    expect(withItem.item).toEqual({ path: 'x' });
    expect(withItem.index).toBe(3);
    expect(withItem.items).toEqual([{ path: 'x' }]);
    expect(base.item).toBeUndefined();
    const withIteration = deriveExpressionContext(base, { iteration: 4 });
    expect(withIteration.iteration).toBe(4);
    expect(resolveReferencePath('iteration', withIteration)).toBe(4);
  });
});
