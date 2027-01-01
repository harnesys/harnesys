import { z } from 'zod';
import { NotificationOrgRoleSchema } from './actor.ts';
import { AgentGenerationSettingsSchema } from './agent-model.ts';
import { MODE_ID_RE } from './mode-presets.ts';
import { TRIGGER_SCRIPT_ENV_KEY, TriggerScriptShellSchema } from './trigger-scripts.ts';
import {
  WORKFLOW_LLM_MAX_TOOL_STEPS,
  WORKFLOW_MAX_BRANCH_CASES,
  WORKFLOW_MAX_LOOP_ITERATIONS,
  WORKFLOW_WAIT_MAX_MS,
  WorkflowBranchCaseIdSchema,
  WorkflowBudgetSchema,
  WorkflowErrorModeSchema,
  WorkflowSandboxLimitsSchema,
  WorkflowSlugSchema,
  WorkflowWorkspaceRefSchema,
} from './workflows-common.ts';
import { WorkflowJsonSchemaSchema } from './workflows-json-schema.ts';
import { WorkflowNodeBaseShape } from './workflows-node-base.ts';
import { WorkflowErrorCodeSchema } from './workflows-status.ts';

export * from './workflows-decision.ts';
export * from './workflows-integration-steps.ts';
export * from './workflows-node-base.ts';

export const WorkflowPermissionOverrideSchema = z
  .object({
    allow: z.array(z.string().min(1)).max(500).optional(),
    deny: z.array(z.string().min(1)).max(500).optional(),
  })
  .strict();
export type WorkflowPermissionOverride = z.infer<typeof WorkflowPermissionOverrideSchema>;

export const WorkflowPromptTemplateSchema = z.string().trim().min(1).max(100_000);
export type WorkflowPromptTemplate = z.infer<typeof WorkflowPromptTemplateSchema>;
export const StartNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('start'),
  })
  .strict();
export type StartNode = z.infer<typeof StartNodeSchema>;

export const EndNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('end'),
    output: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type EndNode = z.infer<typeof EndNodeSchema>;

export const AgentNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('agent'),
    prompt: WorkflowPromptTemplateSchema,
    agentId: z.string().uuid(),
    /**
     * Agent-local mode or organization mode preset id for this step. Omitted uses the agent's
     * default mode; "default" explicitly disables mode overrides.
     */
    modeId: z.string().regex(MODE_ID_RE).max(48).optional(),
    /** Skills requested with the step prompt (composer skill mention semantics). */
    skills: z
      .array(z.string().regex(/^[A-Za-z0-9:_-]{1,120}$/))
      .max(10)
      .optional(),
    outputSchema: WorkflowJsonSchemaSchema.optional(),
    workspace: WorkflowWorkspaceRefSchema.optional(),
    model: z.string().trim().min(1).max(200).optional(),
    effort: z.string().trim().min(1).max(64).optional(),
    tools: z.array(z.string().trim().min(1)).max(200).optional(),
    budget: WorkflowBudgetSchema.optional(),
    permissions: WorkflowPermissionOverrideSchema.optional(),
    stallMs: z.number().int().min(1_000).max(3_600_000).optional(),
  })
  .strict();
export type AgentNode = z.infer<typeof AgentNodeSchema>;

export const LlmNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('llm'),
    prompt: WorkflowPromptTemplateSchema,
    /** Explicit model as "provider/model". Omitted uses the project default chat model. */
    model: z.string().trim().min(1).max(400).optional(),
    effort: z.string().trim().min(1).max(64).optional(),
    generation: AgentGenerationSettingsSchema.optional(),
    tools: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
    outputSchema: WorkflowJsonSchemaSchema.optional(),
    /** Maximum model calls when tools are selected; the final call must answer without tools. */
    maxToolSteps: z.number().int().min(1).max(WORKFLOW_LLM_MAX_TOOL_STEPS).optional(),
  })
  .strict();
export type LlmNode = z.infer<typeof LlmNodeSchema>;
export const ScriptNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('script'),
    command: z.string().trim().min(1).max(8000),
    args: z.array(z.string().max(4000)).max(64).optional(),
    shell: TriggerScriptShellSchema.default('bash'),
    env: z.record(z.string().regex(TRIGGER_SCRIPT_ENV_KEY), z.string().max(4000)).optional(),
    cwd: z.string().min(1).max(1024).optional(),
    workspace: WorkflowWorkspaceRefSchema.optional(),
    input: z
      .unknown()
      .describe(
        'Optional custom JSON input rendered from templates and passed as stdin (validated by inputSchema). When omitted stdin is the context snapshot { inputs, steps, ... }.',
      )
      .optional(),
    inputSchema: WorkflowJsonSchemaSchema.optional(),
    outputSchema: WorkflowJsonSchemaSchema.optional(),
    timeoutS: z.number().int().min(1).max(3600).default(60),
    verdict: z.boolean().optional(),
  })
  .strict();
export type ScriptNode = z.infer<typeof ScriptNodeSchema>;

export const TransformNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('transform'),
    code: z.string().min(1).max(100_000),
    when: z.string().min(1).max(4000).optional(),
    seed: z.number().int().optional(),
    inputSchema: WorkflowJsonSchemaSchema.optional(),
    outputSchema: WorkflowJsonSchemaSchema.optional(),
    limits: WorkflowSandboxLimitsSchema.optional(),
  })
  .strict();
export type TransformNode = z.infer<typeof TransformNodeSchema>;

export const BranchCaseSchema = z
  .object({
    id: WorkflowBranchCaseIdSchema,
    when: z.string().trim().min(1).max(4000),
    label: z.string().trim().min(1).max(160).optional(),
  })
  .strict();
export type BranchCase = z.infer<typeof BranchCaseSchema>;

export const BranchNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('branch'),
    cases: z.array(BranchCaseSchema).min(1).max(WORKFLOW_MAX_BRANCH_CASES),
    default: z
      .object({ label: z.string().trim().min(1).max(160).optional() })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((node, ctx) => {
    const ids = node.cases.map((entry) => entry.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['cases'], message: 'branch case ids must be unique' });
    }
  });
export type BranchNode = z.infer<typeof BranchNodeSchema>;

export const WorkflowHumanAssigneeSchema = z
  .object({
    actorIds: z.array(z.string().uuid()).max(100).optional(),
    orgRoles: z.array(NotificationOrgRoleSchema).optional(),
    issueAssignee: z.boolean().optional(),
    issueAuthor: z.boolean().optional(),
    initiator: z.boolean().optional(),
  })
  .strict();
export type WorkflowHumanAssignee = z.infer<typeof WorkflowHumanAssigneeSchema>;

export const HumanNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('human'),
    kind: z.enum(['approval', 'form', 'question']),
    title: z.string().trim().min(1).max(200),
    prompt: z.string().max(20_000).optional(),
    schema: WorkflowJsonSchemaSchema.optional(),
    options: z.array(z.string().trim().min(1).max(160)).min(1).max(50).optional(),
    allowAttachments: z.boolean().default(false),
    assignee: WorkflowHumanAssigneeSchema.optional(),
    onTimeout: z.enum(['fail', 'cancel']).default('fail'),
  })
  .strict()
  .superRefine((node, ctx) => {
    if (node.kind === 'form' && node.schema === undefined) {
      ctx.addIssue({ code: 'custom', path: ['schema'], message: 'form human steps need a schema' });
    }
    if (node.kind === 'question' && node.options === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'question human steps need options',
      });
    }
  });
export type HumanNode = z.infer<typeof HumanNodeSchema>;

export const WorkflowWaitForSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('timer'),
      durationMs: z.number().int().min(1).max(WORKFLOW_WAIT_MAX_MS),
    })
    .strict(),
  z
    .object({
      kind: z.literal('event'),
      eventName: z.string().min(1).max(200),
      filter: z.record(z.string(), z.unknown()).optional(),
    })
    .strict(),
]);
export type WorkflowWaitFor = z.infer<typeof WorkflowWaitForSchema>;

export const WaitNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('wait'),
    waitFor: WorkflowWaitForSchema,
  })
  .strict();
export type WaitNode = z.infer<typeof WaitNodeSchema>;

export const SubflowNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('subflow'),
    workflowId: z.string().uuid(),
    versionId: z.string().uuid().optional(),
    inputs: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();
export type SubflowNode = z.infer<typeof SubflowNodeSchema>;

export const WORKFLOW_ISSUE_OP_KINDS = [
  'create',
  'createMany',
  'get',
  'update',
  'move',
  'comment',
  'attach',
  'assign',
  'wait',
  'notify',
] as const;
export type WorkflowIssueOpKind = (typeof WORKFLOW_ISSUE_OP_KINDS)[number];
export const WorkflowIssueOpKindSchema = z.enum(WORKFLOW_ISSUE_OP_KINDS);

export const IssueOpNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('issueOp'),
    operation: WorkflowIssueOpKindSchema,
    input: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();
export type IssueOpNode = z.infer<typeof IssueOpNodeSchema>;

export const WorkflowNotifyTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('actor'), actorId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('org-role'), role: NotificationOrgRoleSchema }).strict(),
  z.object({ kind: z.literal('issue-assignee') }).strict(),
  z.object({ kind: z.literal('issue-author') }).strict(),
  z.object({ kind: z.literal('initiator') }).strict(),
]);
export type WorkflowNotifyTarget = z.infer<typeof WorkflowNotifyTargetSchema>;

export const NotifyNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('notify'),
    title: z.string().trim().min(1).max(200),
    text: z.string().min(1).max(8000),
    targets: z
      .array(WorkflowNotifyTargetSchema)
      .min(1)
      .max(50)
      .default([{ kind: 'initiator' }]),
  })
  .strict();
export type NotifyNode = z.infer<typeof NotifyNodeSchema>;

export const NoteNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('note'),
    text: z.string().min(1).max(20_000),
    level: z.enum(['info', 'warning']).default('info'),
  })
  .strict();
export type NoteNode = z.infer<typeof NoteNodeSchema>;

export const FailNodeSchema = z
  .object({
    ...WorkflowNodeBaseShape,
    type: z.literal('fail'),
    code: z.union([WorkflowErrorCodeSchema, WorkflowSlugSchema]),
    message: z.string().trim().min(1).max(4000),
    details: z.unknown().optional(),
  })
  .strict();
export type FailNode = z.infer<typeof FailNodeSchema>;

export const WorkflowStepInputSchema = z.record(z.string(), z.unknown());
export type WorkflowStepInput = z.infer<typeof WorkflowStepInputSchema>;

export const WorkflowStepConfigSchema = z.object({
  workspace: WorkflowWorkspaceRefSchema.optional(),
  inputSchema: WorkflowJsonSchemaSchema.optional(),
  outputSchema: WorkflowJsonSchemaSchema.optional(),
  errorMode: WorkflowErrorModeSchema.optional(),
});
export type WorkflowStepConfig = z.infer<typeof WorkflowStepConfigSchema>;

export const WorkflowLoopGuardSchema = z.object({
  maxIterations: z.number().int().min(1).max(WORKFLOW_MAX_LOOP_ITERATIONS),
});
export type WorkflowLoopGuard = z.infer<typeof WorkflowLoopGuardSchema>;
