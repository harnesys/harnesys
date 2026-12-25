import {
  WORKFLOW_MAX_LOOP_ITERATIONS,
  WORKFLOW_MAX_NODES_PER_GRAPH,
  type WorkflowGraph,
  type WorkflowNode,
} from '@harnesys/contracts';
import {
  analyzeGraph,
  type GraphScope,
  type GraphValidationContext,
  stepsDominatingAllEnds,
  strictDominators,
  unionSets,
} from './graph-analysis.ts';
import { validateJsonSchemaDefinition } from './json-schema.ts';
import { isReservedWorkflowEnvKey } from './types.ts';
import {
  type ExpressionValidationScope,
  transformSyntaxError,
  validateExpressionField,
  validateTemplateField,
  validateTemplatesDeep,
  type WorkflowDataVariable,
} from './validate-expressions.ts';
import {
  isForbiddenWorkflowToolName,
  validateHttpIntegrationFields,
  validateToolIntegrationFields,
} from './validate-integration.ts';
import { validateIssueOpInput } from './validate-issue-op.ts';
import { addValidationIssue, type IssuePath } from './validation-utils.ts';

const NO_VARIABLES: ReadonlySet<WorkflowDataVariable> = new Set();

function validateSchemasAtNode(
  node: WorkflowNode,
  nodePath: IssuePath,
  ctx: GraphValidationContext,
): void {
  const fields: Array<[string, unknown]> = [];
  if (node.type === 'agent' && node.outputSchema !== undefined) {
    fields.push(['outputSchema', node.outputSchema]);
  }
  if (node.type === 'llm' && node.outputSchema !== undefined) {
    fields.push(['outputSchema', node.outputSchema]);
  }
  if (node.type === 'script' || node.type === 'transform') {
    if (node.inputSchema !== undefined) {
      fields.push(['inputSchema', node.inputSchema]);
    }
    if (node.outputSchema !== undefined) {
      fields.push(['outputSchema', node.outputSchema]);
    }
  }
  if (node.type === 'http' || node.type === 'tool') {
    if (node.outputSchema !== undefined) {
      fields.push(['outputSchema', node.outputSchema]);
    }
  }
  if (node.type === 'human' && node.schema !== undefined) {
    fields.push(['schema', node.schema]);
  }
  for (const [field, schema] of fields) {
    for (const issue of validateJsonSchemaDefinition(schema)) {
      addValidationIssue(ctx.issues, {
        path: [...nodePath, field, ...issue.path],
        code: issue.code,
        message: `node "${node.id}" ${field}: ${issue.message}`,
        nodeId: node.id,
      });
    }
  }
}

function validateNodeLimitsAndLinks(
  node: WorkflowNode,
  nodePath: IssuePath,
  ctx: GraphValidationContext,
): void {
  if (node.phase !== undefined && !ctx.phaseIds.has(node.phase)) {
    addValidationIssue(ctx.issues, {
      path: [...nodePath, 'phase'],
      code: 'unknown_phase',
      message: `node "${node.id}" references unknown phase "${node.phase}"`,
      nodeId: node.id,
    });
  }
  if (node.type === 'foreach') {
    if (node.maxItems > ctx.limits.fanoutMaxItems) {
      addValidationIssue(ctx.issues, {
        path: [...nodePath, 'maxItems'],
        code: 'limit_max_items',
        message: `foreach "${node.id}" maxItems (${node.maxItems}) exceeds fanout limit ${ctx.limits.fanoutMaxItems}; adjust fanoutMaxItems`,
        nodeId: node.id,
      });
    }
    if (typeof node.concurrency === 'number') {
      if (
        node.concurrency < ctx.limits.agentConcurrencyMin ||
        node.concurrency > ctx.limits.agentConcurrencyMax
      ) {
        addValidationIssue(ctx.issues, {
          path: [...nodePath, 'concurrency'],
          code: 'limit_max_concurrency',
          message: `foreach "${node.id}" concurrency (${node.concurrency}) is outside ${ctx.limits.agentConcurrencyMin}..${ctx.limits.agentConcurrencyMax}; adjust agentConcurrency limits`,
          nodeId: node.id,
        });
      }
    }
  }
  if (node.type === 'loop') {
    if (node.until === undefined && node.while === undefined) {
      addValidationIssue(ctx.issues, {
        path: [...nodePath, 'until'],
        code: 'loop_missing_condition',
        message: `loop "${node.id}" needs at least one of until or while`,
        nodeId: node.id,
      });
    }
    if (node.maxIterations > WORKFLOW_MAX_LOOP_ITERATIONS) {
      addValidationIssue(ctx.issues, {
        path: [...nodePath, 'maxIterations'],
        code: 'limit_loop_iterations',
        message: `loop "${node.id}" maxIterations (${node.maxIterations}) exceeds ${WORKFLOW_MAX_LOOP_ITERATIONS}`,
        nodeId: node.id,
      });
    }
  }
  if (node.type === 'subflow') {
    if (ctx.subflowDepth + 1 > ctx.maxSubflowDepth) {
      addValidationIssue(ctx.issues, {
        path: nodePath,
        code: 'subflow_depth_exceeded',
        message: `subflow "${node.id}" exceeds subflow depth limit ${ctx.maxSubflowDepth}`,
        nodeId: node.id,
      });
    }
    if (ctx.knownWorkflowIds !== undefined && !ctx.knownWorkflowIds.has(node.workflowId)) {
      addValidationIssue(ctx.issues, {
        path: [...nodePath, 'workflowId'],
        code: 'unknown_subflow_workflow',
        message: `subflow "${node.id}" links to unknown workflow "${node.workflowId}"`,
        nodeId: node.id,
      });
    } else if (node.versionId !== undefined && ctx.knownWorkflowVersions !== undefined) {
      const versions = ctx.knownWorkflowVersions.get(node.workflowId);
      if (versions === undefined || !versions.has(node.versionId)) {
        addValidationIssue(ctx.issues, {
          path: [...nodePath, 'versionId'],
          code: 'subflow_version_missing',
          message: `subflow "${node.id}" references missing version "${node.versionId}" of workflow "${node.workflowId}"`,
          nodeId: node.id,
        });
      }
    }
  }
}

function expressionScope(
  node: WorkflowNode,
  ctx: GraphValidationContext,
  scope: GraphScope,
  availableSteps?: ReadonlySet<string>,
  variables?: ReadonlySet<WorkflowDataVariable>,
): ExpressionValidationScope {
  return {
    availableSteps: availableSteps ?? scope.availableSteps,
    allStepIds: ctx.allStepIds,
    variables: variables ?? scope.variables,
    nodeId: node.id,
    issues: ctx.issues,
  };
}

function validateNodeFields(
  node: WorkflowNode,
  nodePath: IssuePath,
  scope: GraphScope,
  ctx: GraphValidationContext,
): void {
  validateNodeLimitsAndLinks(node, nodePath, ctx);
  validateSchemasAtNode(node, nodePath, ctx);
  const base = expressionScope(node, ctx, scope);
  switch (node.type) {
    case 'start':
      break;
    case 'end':
      if (node.output !== undefined) {
        validateTemplatesDeep(node.output, base, [...nodePath, 'output'], 'output');
      }
      break;
    case 'agent':
      validateTemplateField(node.prompt, base, [...nodePath, 'prompt'], 'prompt');
      break;
    case 'llm': {
      validateTemplateField(node.prompt, base, [...nodePath, 'prompt'], 'prompt');
      if (node.tools !== undefined) {
        for (const [index, tool] of node.tools.entries()) {
          if (!isForbiddenWorkflowToolName(tool)) {
            continue;
          }
          addValidationIssue(ctx.issues, {
            path: [...nodePath, 'tools', index],
            code: 'tool_not_allowed',
            message: `llm "${node.id}" cannot call "${tool}" from a workflow step`,
            nodeId: node.id,
            action:
              'Workflow steps cannot use workflow-control or interactive tools; remove it from tools.',
          });
        }
      }
      break;
    }
    case 'decision': {
      if (typeof node.state === 'string') {
        validateTemplateField(node.state, base, [...nodePath, 'state'], 'state');
      } else {
        validateTemplatesDeep(node.state, base, [...nodePath, 'state'], 'state');
      }
      if (node.images !== undefined) {
        validateTemplatesDeep(node.images, base, [...nodePath, 'images'], 'images');
      }
      for (const questionId of Object.keys(node.questions).sort()) {
        const question = node.questions[questionId];
        if (question === undefined) {
          continue;
        }
        const questionPath = [...nodePath, 'questions', questionId];
        validateTemplateField(
          question.instructions,
          base,
          [...questionPath, 'instructions'],
          `questions.${questionId}.instructions`,
        );
        if (question.type === 'boolean') {
          if (question.criteria?.true !== undefined) {
            validateTemplateField(
              question.criteria.true,
              base,
              [...questionPath, 'criteria', 'true'],
              `questions.${questionId}.criteria.true`,
            );
          }
          if (question.criteria?.false !== undefined) {
            validateTemplateField(
              question.criteria.false,
              base,
              [...questionPath, 'criteria', 'false'],
              `questions.${questionId}.criteria.false`,
            );
          }
        } else if (question.type === 'choice') {
          for (const optionKey of Object.keys(question.criteria).sort()) {
            const description = question.criteria[optionKey];
            if (description === undefined) {
              continue;
            }
            validateTemplateField(
              description,
              base,
              [...questionPath, 'criteria', optionKey],
              `questions.${questionId}.criteria.${optionKey}`,
            );
          }
        } else if (question.type === 'score') {
          for (const [index, level] of question.criteria.entries()) {
            validateTemplateField(
              level,
              base,
              [...questionPath, 'criteria', index],
              `questions.${questionId}.criteria[${index}]`,
            );
          }
        }
      }
      break;
    }
    case 'script':
      validateTemplateField(node.command, base, [...nodePath, 'command'], 'command');
      if (node.args !== undefined) {
        validateTemplatesDeep(node.args, base, [...nodePath, 'args'], 'args');
      }
      if (node.env !== undefined) {
        for (const key of Object.keys(node.env).sort()) {
          if (isReservedWorkflowEnvKey(key)) {
            addValidationIssue(ctx.issues, {
              path: [...nodePath, 'env', key],
              code: 'env_key_reserved',
              message: `script "${node.id}" env key "${key}" is reserved for harness variables and cannot be set`,
              nodeId: node.id,
              action: `Rename or remove env key "${key}"; HARNESYS_* variables are reserved by the harness.`,
            });
          }
        }
        validateTemplatesDeep(node.env, base, [...nodePath, 'env'], 'env');
      }
      if (node.cwd !== undefined) {
        validateTemplateField(node.cwd, base, [...nodePath, 'cwd'], 'cwd');
      }
      if (node.input !== undefined) {
        validateTemplatesDeep(node.input, base, [...nodePath, 'input'], 'input');
      }
      break;
    case 'http':
      validateTemplateField(node.url, base, [...nodePath, 'url'], 'url');
      if (node.headers !== undefined) {
        validateTemplatesDeep(node.headers, base, [...nodePath, 'headers'], 'headers');
      }
      if (node.query !== undefined) {
        validateTemplatesDeep(node.query, base, [...nodePath, 'query'], 'query');
      }
      if (node.body !== undefined) {
        validateTemplatesDeep(node.body, base, [...nodePath, 'body'], 'body');
      }
      validateHttpIntegrationFields(node, nodePath, ctx.issues);
      break;
    case 'tool':
      validateTemplatesDeep(node.input, base, [...nodePath, 'input'], 'input');
      validateToolIntegrationFields(node, nodePath, ctx.issues);
      break;
    case 'transform': {
      const syntaxError = transformSyntaxError(node.code);
      if (syntaxError !== undefined) {
        addValidationIssue(ctx.issues, {
          path: [...nodePath, 'code'],
          code: 'expression_compile_failed',
          message: `transform "${node.id}" code has invalid JS syntax: ${syntaxError}`,
          nodeId: node.id,
        });
      }
      if (node.when !== undefined) {
        validateExpressionField(node.when, base, [...nodePath, 'when'], 'when');
      }
      break;
    }
    case 'branch':
      for (const [index, entry] of node.cases.entries()) {
        validateExpressionField(
          entry.when,
          base,
          [...nodePath, 'cases', index, 'when'],
          `cases[${index}].when`,
        );
      }
      break;
    case 'foreach': {
      validateExpressionField(node.items, base, [...nodePath, 'items'], 'items');
      if (typeof node.concurrency === 'string') {
        validateExpressionField(
          node.concurrency,
          base,
          [...nodePath, 'concurrency'],
          'concurrency',
        );
      }
      if (node.itemKey !== undefined) {
        const vars = new Set(scope.variables);
        vars.add('item');
        vars.add('index');
        vars.add('items');
        validateExpressionField(
          node.itemKey,
          expressionScope(node, ctx, scope, undefined, vars),
          [...nodePath, 'itemKey'],
          'itemKey',
        );
      }
      break;
    }
    case 'loop':
    case 'parallel':
    case 'wait':
      break;
    case 'subflow':
      validateTemplatesDeep(node.inputs, base, [...nodePath, 'inputs'], 'inputs');
      break;
    case 'human':
      validateTemplateField(node.title, base, [...nodePath, 'title'], 'title');
      if (node.prompt !== undefined) {
        validateTemplateField(node.prompt, base, [...nodePath, 'prompt'], 'prompt');
      }
      break;
    case 'issueOp': {
      validateTemplatesDeep(node.input, base, [...nodePath, 'input'], 'input');
      for (const issue of validateIssueOpInput(node.operation, node.input)) {
        addValidationIssue(ctx.issues, {
          path: [...nodePath, 'input', ...issue.path],
          code: 'issue_op_input_invalid',
          message: `issueOp "${node.id}" (${node.operation}) input: ${issue.message}`,
          nodeId: node.id,
        });
      }
      break;
    }
    case 'notify':
      validateTemplateField(node.title, base, [...nodePath, 'title'], 'title');
      validateTemplateField(node.text, base, [...nodePath, 'text'], 'text');
      break;
    case 'note':
      validateTemplateField(node.text, base, [...nodePath, 'text'], 'text');
      break;
    case 'fail':
      validateTemplateField(node.message, base, [...nodePath, 'message'], 'message');
      if (node.details !== undefined) {
        validateTemplatesDeep(node.details, base, [...nodePath, 'details'], 'details');
      }
      break;
  }
}

export function validateWorkflowGraph(
  graph: WorkflowGraph,
  graphPath: IssuePath,
  inherited: GraphScope,
  depth: number,
  ctx: GraphValidationContext,
): void {
  if (depth > ctx.maxGraphNesting) {
    addValidationIssue(ctx.issues, {
      path: graphPath,
      code: 'limit_graph_nesting',
      message: `workflow graph nesting exceeds ${ctx.maxGraphNesting} levels`,
    });
    return;
  }
  if (graph.nodes.length > WORKFLOW_MAX_NODES_PER_GRAPH) {
    addValidationIssue(ctx.issues, {
      path: [...graphPath, 'nodes'],
      code: 'limit_nodes',
      message: `graph has more than ${WORKFLOW_MAX_NODES_PER_GRAPH} nodes`,
    });
  }
  const analysis = analyzeGraph(graph, graphPath, ctx);
  if (analysis === null) {
    return;
  }
  for (const node of graph.nodes) {
    const entry = analysis.byId.get(node.id);
    if (entry === undefined) {
      continue;
    }
    const nodePath: IssuePath = [...graphPath, 'nodes', entry.index];
    const available = unionSets(inherited.availableSteps, strictDominators(analysis, node.id));
    const scope: GraphScope = { availableSteps: available, variables: inherited.variables };
    validateNodeFields(node, nodePath, scope, ctx);
    if (node.type === 'foreach') {
      const vars = unionSets(
        inherited.variables,
        new Set<WorkflowDataVariable>(['item', 'index', 'items']),
      );
      validateWorkflowGraph(
        node.body,
        [...nodePath, 'body'],
        { availableSteps: available, variables: vars },
        depth + 1,
        ctx,
      );
    } else if (node.type === 'loop') {
      const vars = unionSets(inherited.variables, new Set<WorkflowDataVariable>(['iteration']));
      validateWorkflowGraph(
        node.body,
        [...nodePath, 'body'],
        { availableSteps: available, variables: vars },
        depth + 1,
        ctx,
      );
      const loopGuaranteedSteps = unionSets(available, stepsDominatingAllEnds(node.body));
      const untilScope: ExpressionValidationScope = {
        availableSteps: loopGuaranteedSteps,
        allStepIds: ctx.allStepIds,
        variables: vars,
        nodeId: node.id,
        issues: ctx.issues,
      };
      if (node.until !== undefined) {
        validateExpressionField(node.until, untilScope, [...nodePath, 'until'], 'until');
      }
      if (node.while !== undefined) {
        // `while` is evaluated before the first iteration, so body step outputs
        // are not guaranteed to exist yet; use `until` for data-dependent loops.
        const whileScope: ExpressionValidationScope = {
          availableSteps: available,
          allStepIds: ctx.allStepIds,
          variables: vars,
          nodeId: node.id,
          issues: ctx.issues,
        };
        validateExpressionField(node.while, whileScope, [...nodePath, 'while'], 'while');
      }
    } else if (node.type === 'parallel') {
      for (const [branchIndex, branch] of node.branches.entries()) {
        validateWorkflowGraph(
          branch.graph,
          [...nodePath, 'branches', branchIndex, 'graph'],
          { availableSteps: available, variables: inherited.variables },
          depth + 1,
          ctx,
        );
      }
    }
  }
}

export function validateSpecGraph(graph: WorkflowGraph, ctx: GraphValidationContext): void {
  validateWorkflowGraph(
    graph,
    ['graph'],
    { availableSteps: new Set(), variables: NO_VARIABLES },
    0,
    ctx,
  );
}
