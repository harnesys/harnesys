import { definePack } from '../../domain/pack.ts';
import type { AutomationAdminPort } from '../../ports/automation-admin.ts';
import { createAutomationTools } from './tools.ts';
import type { AutomationWorkspacePort } from './workspace.ts';

export interface AutomationsCapabilityPorts {
  automations: AutomationAdminPort;
  workspace?: AutomationWorkspacePort;
}

export const automationsCapability = definePack<
  AutomationsCapabilityPorts,
  Record<string, unknown>
>({
  name: 'automations',
  version: '1.0.0',
  description:
    'Automations: automation_kind_list / automation_list / automation_get / automation_create / automation_create_many / automation_update / automation_action / automation_set_enabled / automation_archive / automation_unarchive / automation_delete / automation_events / automation_fires / automation_script_runs / automation_script_test',
  icon: 'zap',
  meta: {
    tools: [
      {
        name: 'automation_kind_list',
        description:
          'List trigger kinds provided by installed add-ons with their config fields, connection and actions.',
      },
      {
        name: 'automation_list',
        description: 'List trigger instances with label, status, target and scripts.',
      },
      {
        name: 'automation_get',
        description:
          'Read one trigger instance including its full target, pre/post scripts and published actions.',
      },
      {
        name: 'automation_create',
        description:
          'Create a trigger instance for an installed add-on kind, or a platform event subscription when addonId and kind are omitted, with optional workspace and pre/post scripts.',
      },
      {
        name: 'automation_create_many',
        description:
          'Create several trigger instances in one call; each item carries the automation_create input and fails independently.',
      },
      {
        name: 'automation_update',
        description:
          'Update label, config, instructions, enabled state or target fields (workspace, scripts, workflow target) of a trigger instance.',
      },
      {
        name: 'automation_action',
        description:
          'Invoke an add-on operation declared by the kind (status, test, deliveries, rotate_secret, and any other action).',
      },
      {
        name: 'automation_set_enabled',
        description: 'Pause or resume a trigger instance.',
      },
      {
        name: 'automation_archive',
        description:
          'Archive a trigger instance instead of deleting it: stops firing, keeps config, target, scripts and fire journal. Reversible.',
      },
      {
        name: 'automation_unarchive',
        description: 'Restore an archived trigger instance to its previous enabled/paused state.',
      },
      {
        name: 'automation_delete',
        description:
          'Delete a trigger instance permanently (also works on archived rows). Requires confirm=true.',
      },
      {
        name: 'automation_events',
        description:
          'Event catalog for platform subscriptions: name and source per entry, title only on add-on entries; pass name to return only that entry with payload, the JSON Schema of the event payload — subscription filters are dot-paths into it; patterns are globs over the full event name.',
      },
      {
        name: 'automation_fires',
        description:
          'Fire journal (7 days): per-fire outcome, reason and runId for an instance or the whole org.',
      },
      {
        name: 'automation_script_runs',
        description: 'Recent pre/post script runs with status, exit code, gate verdict and output.',
      },
      {
        name: 'automation_script_test',
        description:
          'Run a pre-script and gate in the instance workspace without firing the trigger.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createAutomationTools({
      automations: ctx.ports.automations,
      resolveScope: () => ctx.scope,
      ...(ctx.ports.workspace === undefined ? {} : { workspace: ctx.ports.workspace }),
    }),
    instructions:
      'Every add-on trigger is managed through the automation_* tools: list kinds with automation_kind_list, create with automation_create or automation_create_many, inspect with automation_get, edit with automation_update. once:true makes any trigger one-shot: after its first accepted fire it archives itself instead of firing again. Prefer automation_archive over automation_delete for a reversible, auditable stop; automation_list { archived: true } reads the archive, automation_unarchive restores, and automation_delete (confirm) is the permanent step, runnable manually or from a scheduled automation. ' +
      'automation_create takes targetKind: current (this chat and you), new (a dedicated thread the host creates for agentId, defaults to you), existing (threadId whose members already include agentId), script (scripts only with workspace and pre script), notify (channel+recipient) or workflow (workflowId, optional workflowVersion and args inputs; starts a workflow run on each fire with no agent in this chat); the result delivery names the destination (thread and agent, notify channel, script job or workflow), createdThread reports the thread a "new" target made, and readback gives the automation_fires/threads_tail calls to verify the fire. clientKey makes a create retry-safe: the same key returns the stored instance (deduplicated) instead of a second one. automation_kind_list also returns the org timezone that cron kinds evaluate in. ' +
      'Platform event subscriptions skip the add-on: read the catalog with automation_events — pass name to get that entry with payload, the JSON Schema of the event payload, because filters are dot-paths into it; then call automation_create without addonId/kind with config { events: "comma-separated glob patterns", filters?: "JSON string" } and a thread target; automation_fires reads the per-fire journal (7 days) with outcome and reason, filterable by outcome and since. ' +
      'A trigger kind carries its own config fields; automation_kind_list returns them with type, required, options and help, so build config from that schema instead of guessing. ' +
      'Kind-specific operations (status, test, deliveries, rotate_secret, and any other) are declared as actions: discover them in automation_kind_list or automation_get and invoke them with automation_action. ' +
      'Pre/post scripts are part of the target: pass scripts to automation_create/automation_update, or update only the scripts by passing scripts to automation_update. ' +
      'A pre script with a gate is the way to build "fire only when there is work": the script runs before the fire limits and an unmatched gate or exit 2 suppresses the run. ' +
      'When the agent is not needed at all, set scripts.agent to "never" (the pre script is the whole job) or "conditional" with an escalate rule (the agent starts only when the script fails or its gate passes, carrying the script diagnostics) so a healthy run costs no tokens. In both non-always modes the script is a detached job: the fire returns outcome script-running without waiting, automation_script_runs shows the running row and the final status/output, and the fire journal entry settles to fired/script-only/failed. Debug with automation_script_runs and automation_script_test. ' +
      'Client-side polling is not a substitute for a trigger: arm a trigger and let the host fire it. ' +
      'load_skill { name: "automations" } carries the config field types, the gate matrix and the action table; the scripts parameter schema of automation_create and automation_update also documents the gate arms inline.',
  }),
});
