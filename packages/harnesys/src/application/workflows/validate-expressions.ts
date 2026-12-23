import type { WorkflowValidationIssue } from '@harnesys/contracts';
import {
  extractExpressionReferences,
  extractTemplateExpressions,
  parseReferencePath,
  type ReferenceSegment,
} from './references.ts';
import { addValidationIssue, type IssuePath, isRecord } from './validation-utils.ts';

export type WorkflowDataVariable = 'item' | 'index' | 'items' | 'iteration';

const DATA_VARIABLE_ROOTS: ReadonlySet<string> = new Set(['item', 'index', 'items', 'iteration']);
const GLOBAL_ROOTS: ReadonlySet<string> = new Set([
  'inputs',
  'steps',
  'item',
  'index',
  'items',
  'iteration',
  'now',
  'nowIso',
  'random',
]);

export interface ExpressionValidationScope {
  availableSteps: ReadonlySet<string>;
  allStepIds: ReadonlySet<string>;
  variables: ReadonlySet<WorkflowDataVariable>;
  nodeId: string;
  issues: WorkflowValidationIssue[];
}

function checkReferenceSegments(
  segments: readonly ReferenceSegment[],
  dynamicTail: boolean,
  raw: string,
  scope: ExpressionValidationScope,
  path: IssuePath,
  fieldName: string,
  templateOnly: boolean,
): void {
  const root = segments[0];
  if (typeof root !== 'string') {
    return;
  }
  if (templateOnly && !GLOBAL_ROOTS.has(root)) {
    addValidationIssue(scope.issues, {
      path,
      code: 'template_reference_unknown',
      nodeId: scope.nodeId,
      message: `template in ${fieldName} uses unknown reference "${raw}"; templates only substitute inputs/steps/item/index/items/iteration data`,
    });
    return;
  }
  if (!GLOBAL_ROOTS.has(root)) {
    return;
  }
  if (root === 'steps') {
    if (dynamicTail) {
      addValidationIssue(scope.issues, {
        path,
        code: 'dynamic_step_reference',
        nodeId: scope.nodeId,
        message: `expression in ${fieldName} uses a dynamic steps[...] reference; step references must be static`,
      });
      return;
    }
    const referenced = segments[1];
    if (typeof referenced !== 'string' || referenced.length === 0) {
      addValidationIssue(scope.issues, {
        path,
        code: 'steps_reference_missing_node',
        nodeId: scope.nodeId,
        message: `expression in ${fieldName} references "steps" without a step id`,
      });
      return;
    }
    if (scope.availableSteps.has(referenced)) {
      return;
    }
    if (scope.allStepIds.has(referenced)) {
      addValidationIssue(scope.issues, {
        path,
        code: 'step_reference_not_preceding',
        nodeId: scope.nodeId,
        message: `node "${scope.nodeId}" ${fieldName} references step "${referenced}" which is not guaranteed to have executed before this node`,
      });
      return;
    }
    addValidationIssue(scope.issues, {
      path,
      code: 'unknown_step_reference',
      nodeId: scope.nodeId,
      message: `node "${scope.nodeId}" ${fieldName} references unknown step "${referenced}"`,
    });
    return;
  }
  if (DATA_VARIABLE_ROOTS.has(root) && !scope.variables.has(root as WorkflowDataVariable)) {
    const requirement = root === 'iteration' ? 'a loop body or loop condition' : 'a foreach body';
    addValidationIssue(scope.issues, {
      path,
      code: 'scope_variable_unavailable',
      nodeId: scope.nodeId,
      message: `node "${scope.nodeId}" ${fieldName} uses "${root}" outside ${requirement}`,
    });
  }
}

export function expressionSyntaxError(expression: string): string | undefined {
  try {
    // Mirrors the sandbox wrapper for expressions; compiling only, never executing.
    new Function(`"use strict"; return (\n${expression}\n);`);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function transformSyntaxError(code: string): string | undefined {
  try {
    // Mirrors the sandbox wrapper for transforms; compiling only, never executing.
    new Function('ctx', `"use strict";\n${code}`);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function validateExpressionField(
  expression: string,
  scope: ExpressionValidationScope,
  path: IssuePath,
  fieldName: string,
): void {
  const syntaxError = expressionSyntaxError(expression);
  if (syntaxError !== undefined) {
    addValidationIssue(scope.issues, {
      path,
      code: 'expression_compile_failed',
      nodeId: scope.nodeId,
      message: `node "${scope.nodeId}" ${fieldName} has invalid JS syntax: ${syntaxError}`,
    });
    return;
  }
  for (const reference of extractExpressionReferences(expression)) {
    checkReferenceSegments(
      reference.segments,
      reference.dynamicTail,
      reference.raw,
      scope,
      path,
      fieldName,
      false,
    );
  }
}

export function validateTemplateField(
  template: string,
  scope: ExpressionValidationScope,
  path: IssuePath,
  fieldName: string,
): void {
  if (!template.includes('{{')) {
    return;
  }
  const parsed = extractTemplateExpressions(template);
  if (!parsed.ok) {
    addValidationIssue(scope.issues, {
      path,
      code: 'template_syntax',
      nodeId: scope.nodeId,
      message: `node "${scope.nodeId}" ${fieldName}: ${parsed.message ?? 'invalid template'}`,
    });
    return;
  }
  for (const expression of parsed.expressions) {
    const reference = parseReferencePath(expression);
    if (!reference.ok) {
      addValidationIssue(scope.issues, {
        path,
        code: 'template_expression_invalid',
        nodeId: scope.nodeId,
        message: `node "${scope.nodeId}" ${fieldName}: templates only support data references (${reference.message})`,
      });
      continue;
    }
    checkReferenceSegments(
      reference.path.segments,
      false,
      reference.path.raw,
      scope,
      path,
      fieldName,
      true,
    );
  }
}

export function validateTemplatesDeep(
  value: unknown,
  scope: ExpressionValidationScope,
  path: IssuePath,
  fieldName: string,
): void {
  if (typeof value === 'string') {
    validateTemplateField(value, scope, path, fieldName);
    return;
  }
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      validateTemplatesDeep(entry, scope, [...path, index], fieldName);
    }
    return;
  }
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      validateTemplatesDeep(entry, scope, [...path, key], fieldName);
    }
  }
}
