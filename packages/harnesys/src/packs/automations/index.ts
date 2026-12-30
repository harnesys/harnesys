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
    'Automations: automation (unified by action: kind_list/list/get/create/update/action/set_enabled/archive/unarchive/delete/events/fires/script_runs/script_test) / automation_kind_list / automation_list / automation_get / automation_create (one input or items batch) / automation_update / automation_action / automation_lifecycle (action set_enabled|archive|unarchive|delete) / automation_logs (action events|fires|script_runs) / automation_script_test',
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
          'Create a trigger instance for an installed add-on kind, or a platform event subscription when addonId and kind are omitted, with optional workspace and pre/post scripts. Pass one input at top level, or items: [...] (1-20 inputs) to create several in one call; each item succeeds or fails independently.',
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
        name: 'automation_lifecycle',
        description:
          'Manage a trigger instance by action: set_enabled pauses or resumes it; archive stops and hides it reversibly; unarchive restores it to its previous enabled/paused state; delete removes it permanently (also works on archived rows) and requires confirm=true.',
      },
      {
        name: 'automation_logs',
        description:
          'Read automation logs by action: events = event catalog for platform subscriptions (with payload schema when name is passed); fires = fire journal (7 days) for an instance or the whole org; script_runs = recent pre/post script runs with status, exit code, gate verdict and output.',
      },
      {
        name: 'automation_script_test',
        description:
          'Run a pre-script and gate in the instance workspace without firing the trigger.',
      },
      {
        name: 'automation',
        description:
          'Manage automations through one action-based tool: kind_list, list, get, create, update, action, set_enabled, archive, unarchive, delete, events, fires, script_runs and script_test. The standalone automation_* tools remain available and equivalent.',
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
      'Every add-on trigger is managed through the automations pack in two equivalent formats: the unified action-based `automation` tool (actions kind_list, list, get, create, update, action, set_enabled, archive, unarchive, delete, events, fires, script_runs, script_test) and the standalone automation_* tools (automation_kind_list, automation_list, automation_get, automation_create, automation_update, automation_action, automation_lifecycle, automation_logs, automation_script_test). Both remain supported; pick one format and use it consistently. List kinds with automation_kind_list (or automation action "kind_list"), create with automation_create (or action "create"; one input at top level or items: [...] for a batch of 1-20 created independently), inspect with automation_get (or action "get"), edit with automation_update (or action "update"). once:true makes any trigger one-shot: after its first accepted fire it archives itself instead of firing again. Prefer lifecycle archive (automation_lifecycle action "archive" or automation action "archive") over delete for a reversible, auditable stop; automation_list { archived: true } (or automation action "list" archived: true) reads the archive, unarchive restores, and delete (confirm) is the permanent step, runnable manually or from a scheduled automation. ' +
      'Choose the kind by the task, not habit: call automation_kind_list before the first automation_create even when a schedule is requested — an installed add-on event kind whose description says "Fires when …" fits reactions to arrivals (its config does the filtering), scheduler.cron fits sweeps, digests and deadlines (it wakes on every tick) and a notify target runs no agent and costs zero tokens; a reaction plus a periodic pass is two instances on one thread. ' +
      'automation_create takes targetKind: current (this chat and you), new (a dedicated thread the host creates for agentId, defaults to you), existing (threadId whose members already include agentId), script (scripts only with workspace and pre script), notify (channel+recipient) or workflow (workflowId, optional workflowVersion and args inputs; starts a workflow run on each fire with no agent in this chat); the result delivery names the destination (thread and agent, notify channel, script job or workflow), createdThread reports the thread a "new" target made, and readback gives the automation_logs action "fires"/threads action "tail" calls to verify the fire. clientKey makes a create retry-safe: the same key returns the stored instance (deduplicated) instead of a second one. automation_kind_list also returns the org timezone that cron kinds evaluate in. ' +
      'Platform event subscriptions skip the add-on: read the catalog with automation_logs action "events" — pass name to get that entry with payload, the JSON Schema of the event payload, because filters are dot-paths into it; then call automation_create without addonId/kind with config { events: "comma-separated glob patterns", filters?: "JSON string" } and a thread target; automation_logs action "fires" reads the per-fire journal (7 days) with outcome and reason, filterable by outcome and since. ' +
      'A trigger kind carries its own config fields; automation_kind_list returns them with type, required, options and help, so build config from that schema instead of guessing. ' +
      'Kind-specific operations (status, test, deliveries, rotate_secret, and any other) are declared as actions: discover them in automation_kind_list or automation_get and invoke them with automation_action. ' +
      'Pre/post scripts are part of the target: pass scripts to automation_create/automation_update, or update only the scripts by passing scripts to automation_update. ' +
      'A pre script with a gate is the way to build "fire only when there is work": the script runs before the fire limits and an unmatched gate or exit 2 suppresses the run. ' +
      'When the agent is not needed at all, set scripts.agent to "never" (the pre script is the whole job) or "conditional" with an escalate rule (the agent starts only when the script fails or its gate passes, carrying the script diagnostics) so a healthy run costs no tokens. In both non-always modes the script is a detached job: the fire returns outcome script-running without waiting, automation_logs action "script_runs" shows the running row and the final status/output, and the fire journal entry settles to fired/script-only/failed. Debug with automation_logs action "script_runs" and automation_script_test. ' +
      'Client-side polling is not a substitute for a trigger: arm a trigger and let the host fire it. ' +
      'load_skill { name: "automations" } carries the config field types, the gate matrix and the action table; the scripts parameter schema of automation_create and automation_update also documents the gate arms inline.',
  }),
});
