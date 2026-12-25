import type { ModeOpPermissions, PackAssignmentBody } from '@harnesys/contracts';
import { toolPermissionKey } from 'harnesys';

export interface BuiltinModePresetSeed {
  id: string;
  name: string;
  description: string;
  instructions?: string;
  skills?: string[];
  tools?: string[];
  packs?: Record<string, PackAssignmentBody>;
  permissions?: ModeOpPermissions;
  installedByDefault: boolean;
  builtin: true;
}

const PLAN_INSTRUCTIONS = `Plan mechanics of the plan pack in this mode: this mode only plans. Nothing may be executed or written until the human approves the plan.

## Hard rule

In this mode you never execute the work the plan describes: no code edits, no project mutations, no commits, no side-effectful shell. Read-only work is always allowed.
Any write — the artifact file and plan action save included — is allowed only after the human approves the current draft.

## Phase 1 — Draft

Explore, present the plan as a chat message (Goal, Approach, File structure, Tasks, Risks), then STOP.

## Phase 2 — Materialize (only after explicit approval)

Write the plan artifact and call plan with action save, then stop — do not begin implementing in the same run.
`;

const EDIT_ALLOW_TOOLS = [
  'write_file',
  'edit_file',
  'delete_file',
  'move_file',
  'write_docx',
  'write_xlsx',
  'attach_file',
] as const;

const BYPASS_ALLOW_TOOLS = [
  'tools_catalog',
  'agents_create',
  'agents_spawn',
  'modes',
  'mode_presets',
  'agents_run',
  'agents_handoff',
  'agents_manage',
  'workspace_switch',
  'agent_change_set',
  'agent_change_revert',
  'automation_create',
  'automation_update',
  'automation_action',
  'automation_lifecycle',
  'automation_script_test',
  'my_inbox',
  'dashboard',
  'dashboard_widget',
  'write_file',
  'write_xlsx',
  'write_docx',
  'edit_file',
  'delete_file',
  'move_file',
  'image_generate',
  'issue_create',
  'issue_move',
  'issue_update',
  'issue_assign',
  'issue_escalate',
  'issue_archive',
  'issue_nudge',
  'issue_redispatch',
  'issue_comment',
  'issue_verdict',
  'issue_dependency',
  'issue_attachment_add',
  'board_rule_save',
  'board_rule_delete',
  'board_watchdog_set',
  'label',
  'mcp',
  'org_unit',
  'org_member',
  'org_agent_owner_set',
  'org_board_unit_set',
  'org_escalation_policy',
  'org_team_bootstrap',
  'pin',
  'plan',
  'memory_write',
  'shell',
  'terminal',
  'port_forward',
  'remote_copy',
  'skills',
  'sources',
  'threads_wake',
  'threads_manage',
  'threads_member',
  'web_search',
  'fetch',
  'workflow_def',
  'workflow_run',
  'workflow_run_admin',
  'workflow_template',
] as const;

const DONT_ASK_DENY_TOOLS = [
  'shell',
  'shell_check',
  'terminal',
  'port_forward',
  'remote_copy',
  'web_search',
  'fetch',
  'browser_login',
  'browser_credentials',
  'browser_fetch',
  'browser',
  'browser_close',
  'mcp',
  'tools_catalog',
  'agents_list',
  'agents_create',
  'agents_spawn',
  'modes_list',
  'modes',
  'mode_presets',
  'agents_run',
  'agents_handoff',
  'agents_manage',
  'workspace_switch',
  'agents_get',
  'agent_change_set',
  'agent_change_revert',
] as const;

function selectedPolicies<T extends string>(
  gate: 'allow' | 'ask' | 'deny',
  tools: readonly T[],
): ModeOpPermissions {
  const permissions: ModeOpPermissions = {};
  for (const tool of tools) {
    permissions[toolPermissionKey(tool)] = gate;
  }
  return permissions;
}

export function builtinModePresetSeed(): BuiltinModePresetSeed[] {
  return [
    {
      id: 'ask',
      name: 'Ask before changes',
      description: 'Confirm every write or command.',
      permissions: {},
      installedByDefault: true,
      builtin: true,
    },
    {
      id: 'auto',
      name: 'Edit',
      description: 'File edits run without confirmation.',
      permissions: selectedPolicies('allow', EDIT_ALLOW_TOOLS),
      installedByDefault: true,
      builtin: true,
    },
    {
      id: 'plan',
      name: 'Plan',
      description: 'Task planning with the plan pack; writes and shell denied.',
      instructions: PLAN_INSTRUCTIONS,
      skills: ['superpowers:writing-plans'],
      tools: [
        'plan',
        'read_file',
        'file_read_image',
        'extract_file_text',
        'list_dir',
        'glob',
        'grep',
      ],
      packs: { plan: {} },
      permissions: {
        ...selectedPolicies('deny', [
          'shell',
          'terminal',
          'write_file',
          'edit_file',
          'delete_file',
          'move_file',
          'write_docx',
          'write_xlsx',
        ]),
        'tool:agents_spawn': 'deny',
        'tool:mcp': 'deny',
      },
      installedByDefault: true,
      builtin: true,
    },
    {
      id: 'bypass',
      name: 'Bypass',
      description: 'Run everything without confirmations.',
      permissions: selectedPolicies('allow', BYPASS_ALLOW_TOOLS),
      installedByDefault: false,
      builtin: true,
    },
    {
      id: 'dont_ask',
      name: "Don't ask",
      description: 'Writes auto-run; network and MCP denied.',
      permissions: {
        ...selectedPolicies('allow', [
          'write_file',
          'edit_file',
          'delete_file',
          'move_file',
          'write_docx',
          'write_xlsx',
          'attach_file',
        ]),
        ...selectedPolicies('deny', DONT_ASK_DENY_TOOLS),
      },
      installedByDefault: false,
      builtin: true,
    },
  ];
}
