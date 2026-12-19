import { definePack } from '../../domain/pack.ts';
import type { BoardWatchdogPort } from '../../ports/board-watchdog.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { createBoardWatchdogTools } from './board-watchdog-tools.ts';
import { createIssueLinkTools } from './create-issue-link-tools.ts';
import { createIssueListTool } from './create-issue-list-tool.ts';
import { createIssueMetaTools } from './create-issue-meta-tools.ts';
import { createIssueTools } from './create-issue-tools.ts';
import { createIssueWorkspaceTools } from './create-issue-workspace-tools.ts';
export interface IssuesCapabilityPorts {
  issues: IssueTrackerPort;
  watchdog: BoardWatchdogPort;
}
export const issuesCapability = definePack<IssuesCapabilityPorts, Record<string, unknown>>({
  name: 'issues',
  version: '1.0.0',
  description:
    'Issue boards: issue_board_list / source_list / board_create / board_update / board_unit_set / board_status_add / board_status_update / board_status_remove / board_status_reorder / board_archive / board_rule_save / board_rule_delete / board_flow_get / board_watchdog_set / board_delete / issue_create / issue_move / issue_update / issue_assign / issue_escalate / issue_archive / issue_nudge / issue_redispatch / issue_get / issue_list / issue_comment / issue_verdict / issue_dependency / issue_attachment_add / label_list / label_create / label_delete',
  icon: 'issues',
  meta: {
    tools: [
      {
        name: 'issue_board_list',
        description:
          'List issue boards with statuses (per-column run-cap override and current attempts per column), board-default run cap, owning unit (departmentId) and automation rules.',
      },
      {
        name: 'source_list',
        description:
          'List sources an issue can bind to (git or folder) with name, absolute source path on this run host, kind, default branch and the default source flag. Pass path as sourcePath to issue_create/issue_update.',
      },
      {
        name: 'board_create',
        description:
          'Create an issue board from a template (name, template, optional description/color/icon and board-default run cap maxRunsPerStatus).',
      },
      {
        name: 'board_update',
        description:
          'Edit board fields (name/description/color/icon, board-default run cap maxRunsPerStatus). Manage columns with board_status_*, the owning unit with board_unit_set and column rules with board_rule_save / board_rule_delete.',
      },
      {
        name: 'board_unit_set',
        description:
          'Set or clear the board owning unit used as the escalation start (departmentId, null clears).',
      },
      {
        name: 'board_status_add',
        description:
          'Add a board column (permanent key, label, category, order, color, entry flag). Only started columns fire agents on entry.',
      },
      {
        name: 'board_status_update',
        description:
          'Edit a board column label/category/order/color/entry flag; the key is immutable.',
      },
      {
        name: 'board_status_remove',
        description: 'Delete an empty board column. Requires confirm=true.',
      },
      {
        name: 'board_status_reorder',
        description: 'Set the column order from a full list of status keys.',
      },
      {
        name: 'board_archive',
        description:
          'Archive a board (hide it without deleting) or restore it with archived=false; its issues, columns and rules are unchanged.',
      },
      {
        name: 'board_rule_save',
        description:
          'Create or update a board automation rule (trigger -> conditions -> actions; conditions: has_label, has_not_label, has_priority, has_type, has_open_blockers, assignee_kind, attempts). Omit ruleId to append a new rule; pass ruleId to update. A run_settled trigger may name the source column (statusKey) and filter on the run verdict (verdicts) or on the absence of one (noVerdict: true, mutually exclusive with verdicts), so one column can branch on approved versus rejected versus no result after settle. A script_settled trigger matches a run_script action step by step and outcomes (completed, failed, timeout, cancelled), with optional statusKey and the same verdicts/noVerdict filter; run_script runs a command in the card workspace (stdin gets the board-script JSON document with card context, not the script command; stdout is one JSON object with a declared verdict), phase gate suppresses the next dispatch until settled while effect is a detached side effect, and comment controls the card comment; a running/unhandled gate blocks dispatch with blockedReason, moving out cancels an active gate, archiving cancels active scripts, and preview reports waiting for a gate script or blocked for an active gate (an unsaved preview rule uses a stable preview-only ruleId).',
      },
      {
        name: 'board_rule_delete',
        description: 'Delete a board automation rule. Requires confirm=true.',
      },
      {
        name: 'board_flow_get',
        description:
          "Read-only derived view of a board's declared flow: columns as nodes (with the first status_entered assign target), run_settled rules as edges (source column or global, outcomes, verdict filter or null, set_status target or an in-place retry), scripts as the run_script steps (step, ruleId, phase, command, verdicts, statusKey and script_settled branches), the mode (flow = the platform moves cards on settle, manual = cards move by issue_move) and actionable warnings about ambiguous or missing transitions, missing executors, dead script refs (script-dead-ref), duplicate script steps (script-duplicate-step) and gate steps without script_settled branches (script-missing-branch).",
      },
      {
        name: 'board_watchdog_set',
        description:
          'Create or update the board watchdog: a board-scope status_aged escalation policy (watched status set + notify/assign/set_status steps) for one board.',
      },
      {
        name: 'board_delete',
        description: 'Delete a board and all its issues. Requires confirm=true.',
      },
      {
        name: 'issue_create',
        description:
          'Create issues on a board (created in the board entry status unless statusKey is given); accepts an issues batch. Assign with assigneeActorId (canonical) or the deprecated assigneeAgentId agent alias. Board rules for the entered status fire on creation; open blockers suppress agent firing and the result carries fireSuppressed. startDate is the planned start (ISO 8601 date-time with an offset or Z; a YYYY-MM-DD value means all-day in the organization timezone) the roadmap draws the bar from, dueDate the deadline; both are optional. startDate is not used by rules or escalation — only dueDate is. Optional sourcePath/branch bind the run workspace.',
      },
      {
        name: 'issue_move',
        description:
          'Move issues to any status of their board (transitions are free); accepts a moves batch. When the board declares an edge for the card\'s current column (a run_settled rule pinned with statusKey that carries set_status, visible in issue_board_list and issue_get.next.onSettle), the platform moves the card on settle — issue_move is the manual exception when no edge covers the outcome (or an explicit override). An edge may also filter on the run verdict recorded with issue_verdict, so one column branches on approved versus rejected without a move. A move by the card\'s own active run is a self-handoff: accepted, the target column resolves the next owner, the response reports dispatch.state="handoff" (dispatch.runId null) and the next run starts only after that run settles; no stopActiveRun parameter, and a move that would dispatch another agent while a run is active returns the active-execution conflict. Moving into a finished or cancelled status stops the active run and posts a Run stopped comment; a run moving its own card into a finished status is exempt, a cancelled status stops it too. Optional assigneeActorId override (people and agents) fires the new agent in a started status; assigneeAgentId is a deprecated agent alias; optional comment. Open blockers suppress agent firing without blocking the move; the result then names the blockers in fireSuppressed. Moving out of a column waiting on a gate cancels the active gate; preview reports blocked for an active gate, waiting for a resolved gate script or self-handoff.',
      },
      {
        name: 'issue_update',
        description:
          'Edit issue fields, labels, assigneeActorId ("unassign" clears; assigneeAgentId is a deprecated agent alias), startDate and dueDate ("clear"), parentIssueId (re-parent under an existing issue id, "clear" detaches to the top level, arbitrary depth, cycles rejected), or move between boards; accepts an updates batch. startDate is the planned start (ISO 8601 date-time with an offset or Z; a YYYY-MM-DD value means all-day in the organization timezone); dueDate stays the deadline that drives escalation at that exact instant. Changing assignee in a started column may start a run unless a running/unhandled script gate blocks it with blockedReason; explicit reassignment may bypass a settled failed script gate but never a running/unhandled script.',
      },
      {
        name: 'issue_assign',
        description:
          'Assign an issue to an actor, a unit lead, or the assignee unit lead; returns the resolved assignee and dispatch state. Assigning an agent in a started column may bypass a settled failed script gate, while a running/unhandled gate blocks with blockedReason. stopActiveRun must be explicit to replace an active run.',
      },
      {
        name: 'issue_escalate',
        description:
          'Preview the applicable escalation policy, anchor, next step, resolved targets and an advance option for a blocked step; fires only with confirm=true (fire=true without confirm is refused). advance=true with confirm skips unresolved earlier steps, audits them as manual-skip and fires the next resolvable step; it never skips a claimed/in-flight step. A step already claimed by the scheduled sweep returns a retryable ESCALATION_STEP_IN_FLIGHT conflict (retry/reassign). A no-pending-step result names the reason and offers reassignment.',
      },
      {
        name: 'issue_archive',
        description:
          'Archive issues to hide them from the active board (restore with archived=false); accepts an issueIds batch. Archived issues stay readable via issue_get or issue_list includeArchived=true. Archiving cancels active scripts for the card and returns the current snapshot; restoring never replays old script results.',
      },
      {
        name: 'issue_nudge',
        description:
          'Re-fire the assigned agent on issues in a started status (after edits); refuses a card blocked by a rule guard (use issue_redispatch to force), returns failed with blockedReason for a running/unhandled script gate, and may bypass a settled failed script gate. Accepts an issueIds batch.',
      },
      {
        name: 'issue_redispatch',
        description:
          'Force a fresh dispatch attempt on a started-status issue (retry a suppressed/busy card without moving it); optional agentId override. As an explicit action it lifts the run cap once and may bypass a settled failed script gate, but a running/unhandled gate returns the card blocked with blockedReason even without an assignee.',
      },
      {
        name: 'issue_get',
        description:
          "Full issue view: comments, subtasks, dependencies, attachments and board automation rules. assignee is {id, kind, displayName}; dispatch names the run state explicitly (agent state may be handoff: the run moved the card and the next run waits for settle). sourcePath is the absolute source root on this host, worktree is {branch, path}; attachments carry source name, source root and relative path. lastRun is the latest settled execution with its outcome and verdict (null when the run recorded no verdict). blockedReason carries a script gate waiting/running/awaiting/no-branch detail; scriptRuns lists recent run_script step rows with verdict, matchedRuleId, handledAt and output tails. next.onSettle lists the settle rules that match the card's current column; a rule with a set_status action is the edge that moves the card and names its targetStatusKey (null when the rule only re-assigns in place), verdicts is null without a verdict filter (a verdict-filtered edge fires only for a listed verdict and is listed even before one exists), noVerdict is true only for an edge that fires when the run recorded no verdict (mutually exclusive with verdicts), a pinned edge applies only to its source column and a card moved mid-run does not fire another column's edges.",
      },
      {
        name: 'issue_list',
        description:
          'List issues filtered by board/status/assignee actor/assignee kind/label/priority/type; assigneeAgentId is a deprecated agent alias. Unknown boardId, statusKey or assigneeActorId error instead of returning an empty list. compact:true returns board-friendly rows { id, title, statusKey, assignee, updatedAt } without descriptions.',
      },
      {
        name: 'issue_comment',
        description: 'Add comments to issues as this agent; accepts a comments batch.',
      },
      {
        name: 'issue_verdict',
        description:
          'Record the business result of the current run on its card (approved, rejected, won, lost or any lowercase token; examples, not a closed vocabulary). The card does not move: a run_settled rule that lists verdicts moves it on settle. One call per run, a later call replaces the recorded verdict; a settled run is final. The optional note is posted as a comment.',
      },
      {
        name: 'issue_dependency',
        description:
          'Add or remove issue dependencies (blocks/relates/duplicate); accepts a links batch.',
      },
      {
        name: 'issue_attachment_add',
        description:
          'Attach files to issues: sourceRoot (absolute source root) + filePath stays a live pointer into that source; omit sourceRoot to snapshot filePath from the run root; accepts an attachments batch.',
      },
      { name: 'label_list', description: 'List dispatch labels.' },
      {
        name: 'label_create',
        description: 'Create dispatch labels; accepts a labels batch.',
      },
      {
        name: 'label_delete',
        description: 'Delete dispatch labels. Requires confirm=true. Accepts a labelIds batch.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: [
      ...createIssueTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      createIssueListTool({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createIssueLinkTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createIssueWorkspaceTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createIssueMetaTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createBoardWatchdogTools({ watchdog: ctx.ports.watchdog, resolveScope: () => ctx.scope }),
    ],
    instructions:
      'For issue board work — planning, dispatch, board rules, edges, verdicts, escalation and workflow recipes — load the issue-ops skill when enabled and follow it; each issue tool description states its own contract. Prefer batch inputs for bulk board edits. Never park a run on a wait signal for a dispatched issue: end the turn and subscribe to platform:issues:execution-settled for that issue instead.',
  }),
});
