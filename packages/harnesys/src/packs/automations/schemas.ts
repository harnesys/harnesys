import type { JsonSchema } from '../../domain/json-schema.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { AUTOMATION_TARGET_KINDS } from './automation-target.ts';
import { GATE_ARMS_SHAPE } from './gate-shape.ts';
import type { AutomationWorkspacePort } from './workspace.ts';

export interface AutomationToolsDeps {
  automations: AutomationAdminPort;
  resolveScope: () => CapabilityScope;
  workspace?: AutomationWorkspacePort;
}

export const TARGET_AGENT_RULE =
  'targetKind picks the destination: "current" wakes THIS chat and YOU; "new" creates a dedicated chat thread titled with the label and wakes agentId there (agentId defaults to you); "existing" wakes the threadId you pass, where agentId (defaults to you) must already be a thread member — personal threads hold exactly one agent, and a group thread must include the agent (threads_member_add adds it when you are a member); "script" runs scripts only with no agent or thread and requires workspace plus scripts with a pre job script; "notify" sends channel+recipient with no agent run. The tool result\'s delivery names thread and agent, createdThread reports a thread made by targetKind "new", readback gives the automation_fires/threads_tail calls, and warning appears whenever a fire does not run you in this chat — read them before concluding a fire was lost. A foreign target is for work that really belongs there (delegation, a shared group thread); say why in the label or instructions instead of targeting another thread by accident. delivery.warning also marks a deleted wake thread: such an instance fires nothing until you retarget it to an existing thread or switch it to notify.';

export const SCRIPTS_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Pre/post scripts with an optional gate (pre, post, agent?: always|conditional|never, escalate). script = { command, args?, shell?: bash|zsh|sh|powershell, timeoutS?: 1..600 before an agent run and for post (default 30), 1..3600 for a scripts-only job, env? }. Gate (pre.gate, escalate.gate) is one arm: ' +
    GATE_ARMS_SHAPE +
    '. pre runs before the fire limits and can suppress the run (exit 2, unmatched gate, or failed command under skip-run). post runs after a terminal run status. agent=never: pre is the whole job, no agent run (post still runs on the script result); agent=conditional: agent run only when escalate matches (onFailure on a failed/timed-out script, or gate passed on the output). A non-always pre script runs detached: the fire returns outcome script-running at once and automation_script_runs shows the running row plus the final status/output. acknowledged is set to true automatically.',
  properties: {
    acknowledged: { type: 'boolean' },
    pre: {
      type: 'object',
      description:
        '{ script, gate?, onError?: skip-run|run-with-note|ignore, injectStdout?, onWorkspaceMissing?: skip-run|fail }',
    },
    post: { type: 'object', description: '{ script, when?: always|success|failure }' },
    agent: {
      type: 'string',
      enum: ['always', 'conditional', 'never'],
      description: 'always | conditional (needs escalate) | never (pre is the job)',
    },
    escalate: {
      type: 'object',
      description:
        '{ onFailure?: boolean (default true), gate? } — agent=conditional needs ≥1 live rule; gate uses the pre gate arms',
    },
  },
};

export const WORKSPACE_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Workspace binding for the target thread or script target: { kind: inherit } | { kind: thread } | { kind: source|worktree|folder, path, subpath? }. path is an absolute path on the host that runs this agent (the caller host): an exact source root resolves to that source, a path inside a source resolves to the source plus the relative subpath, a path inside a worktree resolves to the worktree plus the subpath, and a path outside every source is a folder outside protected roots. A script target requires source/worktree/folder. A "new" target stores the resolved source/worktree/folder reference and validates it on the target host when the automation fires; list/get return path only when the target thread host is this host, otherwise pathUnavailable explains why.',
  oneOf: [
    {
      type: 'object',
      properties: { kind: { const: 'inherit' } },
      required: ['kind'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: { kind: { const: 'thread' } },
      required: ['kind'],
      additionalProperties: false,
    },
    {
      type: 'object',
      properties: {
        kind: { enum: ['source', 'worktree', 'folder'] },
        path: { type: 'string', minLength: 1 },
        subpath: { type: 'string', minLength: 1 },
      },
      required: ['kind', 'path'],
      additionalProperties: false,
    },
  ],
};

const TARGET_KIND_SCHEMA: JsonSchema = {
  type: 'string',
  enum: [...AUTOMATION_TARGET_KINDS],
  description:
    'current = this chat and you; new = dedicated chat thread created for agentId (defaults to you), titled with the label; existing = the threadId you pass, agentId (defaults to you) must already be a member; script = scripts only, no agent or thread, requires workspace and scripts with a pre job script; notify = channel+recipient, no agent run',
};

const CHANNEL_FIELD_SCHEMA: JsonSchema = {
  type: 'string',
  minLength: 1,
  description:
    'Notify-target channel (targetKind "notify"): inbox (always available), telegram, email, webhook (each needs its add-on connected)',
};

const RECIPIENT_FIELD_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Validated against the channel configFields: telegram { chatId: "123" }, email { to: "a@b.c" }, webhook { url: "https://…" }. inbox: {} (org notice), {actorId}, {departmentId, targetKind: "department-lead"|"department-members"}, or {targetKind: "org-role", role: "owner"|"admin"}; validated at save and again at fire, an unresolved or departed target fails with the fix named',
};

export const NOTIFY_FIELD_SCHEMAS = {
  channel: CHANNEL_FIELD_SCHEMA,
  recipient: RECIPIENT_FIELD_SCHEMA,
};

export const CREATE_INPUT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    addonId: {
      type: 'string',
      minLength: 1,
      description:
        'Add-on providing the kind (automation_kind_list); omit together with kind for a platform event subscription',
    },
    kind: {
      type: 'string',
      minLength: 1,
      description: 'Trigger kind of the add-on (automation_kind_list)',
    },
    label: { type: 'string', minLength: 1 },
    targetKind: TARGET_KIND_SCHEMA,
    config: {
      type: 'object',
      description:
        'Kind config validated against its configFields (automation_kind_list); for a platform subscription { events, filters? } with names from automation_events',
    },
    instructions: { type: 'string' },
    threadId: {
      type: 'string',
      description:
        'Wakes this thread; required for targetKind "existing" (threads_list shows ids) and rejected by current/new/script/notify',
    },
    agentId: {
      type: 'string',
      description:
        'Agent that runs fires; defaults to you. This is the agent id from agents_list, not the actorId that issue/board tools take. With "new" the host creates its dedicated thread; with "existing" it must already be a member of threadId; rejected by current/script/notify',
    },
    modeId: {
      type: 'string',
      description: 'Optional agent mode preset id (modes_list); pins the mode every fire runs with',
    },
    workspace: WORKSPACE_SCHEMA,
    scripts: SCRIPTS_SCHEMA,
    enabled: { type: 'boolean' },
    once: {
      type: 'boolean',
      description:
        'One-shot: after the first accepted fire the instance archives itself (enabled=false, archivedAt set) instead of firing again; suppressed fires (dedup, limits, disabled) do not consume it. Restore it with automation_unarchive and set once=false to make it recurring.',
    },
    clientKey: {
      type: 'string',
      minLength: 1,
      maxLength: 128,
      description:
        'Retry-safe idempotency key: repeating the create with the same key returns the stored instance (deduplicated: true) instead of a second one, including its dedicated thread',
    },
    ...NOTIFY_FIELD_SCHEMAS,
  },
  required: ['label', 'targetKind'],
  additionalProperties: false,
};
