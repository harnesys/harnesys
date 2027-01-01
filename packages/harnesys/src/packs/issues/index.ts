import { definePack } from '../../domain/pack.ts';
import type { BoardWatchdogPort } from '../../ports/board-watchdog.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import { createBoardWatchdogTools } from './board-watchdog-tools.ts';
import { createIssueLinkTools } from './create-issue-link-tools.ts';
import { createIssueListTool } from './create-issue-list-tool.ts';
import { createIssueMetaTools } from './create-issue-meta-tools.ts';
import { createIssueTools } from './create-issue-tools.ts';
import { createIssueWorkspaceTools } from './create-issue-workspace-tools.ts';
import {
  markLegacyIssueToolDeprecated,
  markLegacyIssueToolMetaDeprecated,
} from './legacy-deprecation.ts';
import { createUnifiedIssueTools } from './unified-tools.ts';
export interface IssuesCapabilityPorts {
  issues: IssueTrackerPort;
  watchdog: BoardWatchdogPort;
}

const metaTools = [
  {
    name: 'issue',
    description:
      'Read and report on issues by action: get, list, comment, verdict. The standalone issue_get/issue_list/issue_comment/issue_verdict tools remain available but are deprecated.',
  },
  {
    name: 'issue_write',
    description:
      'Create issues by action: create (single or issues batch). The standalone issue_create tool remains available but is deprecated.',
  },
  {
    name: 'issue_edit',
    description:
      'Edit, move or archive issues by action: update, move, archive, unarchive. The standalone issue_update/issue_move/issue_archive tools remain available but are deprecated.',
  },
  {
    name: 'issue_dispatch',
    description:
      'Assign, escalate or re-fire issue dispatch by action: assign, escalate, nudge, redispatch. The standalone issue_assign/issue_escalate/issue_nudge/issue_redispatch tools remain available but are deprecated.',
  },
  {
    name: 'issue_links',
    description:
      'Manage issue dependencies and attachments by action: dependency_add, dependency_remove, attachment_add. The standalone issue_dependency/issue_attachment_add tools remain available but are deprecated.',
  },
  {
    name: 'issue_board',
    description:
      'Read and manage boards, columns, labels and sources by action: list, source_list, flow_get, label_list, create, update, archive, delete, unit_set, status_add, status_update, status_remove, status_reorder, label_create, label_delete. The standalone board/board_status/board_flow_get/issue_board_list/source_list/label tools remain available but are deprecated.',
  },
  {
    name: 'issue_board_rules',
    description:
      'Manage board automation rules and the board watchdog by action: rule_save, rule_delete, watchdog_set. The standalone board_rule_save/board_rule_delete/board_watchdog_set tools remain available but are deprecated.',
  },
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
    name: 'board',
    description:
      'Create and manage an issue board by action: create (template dev/simple/crm/blank, name, optional description/color/icon, board-default run cap maxRunsPerStatus and concurrency limit maxConcurrentRuns), update (name/description/color/icon, board-default run cap and concurrency limit), archive (hide without deleting, archived=false restores), delete (board and its issues, irreversible, requires confirm=true), unit_set (set or clear the board owning unit departmentId used as escalation start). Columns go through board_status, rules through board_rule_save / board_rule_delete.',
  },
  {
    name: 'board_status',
    description:
      'Manage a board column by action: add (permanent key, label, category, order, color, entry flag, per-column run-cap and concurrency limits), update (label/category/order/color/entry flag/limits, key immutable), remove (delete an empty column, requires confirm=true) or reorder (column order from a full list of status keys). Only started columns fire agents on entry.',
  },
  {
    name: 'board_rule_save',
    description:
      'Create or update a board automation rule (trigger -> conditions -> actions; guards, run_script and run_workflow steps). Omit ruleId to append a new rule (trigger and actions required); pass ruleId to update. Triggers filter by statusKey, outcomes, verdicts or noVerdict (verdicts and noVerdict are mutually exclusive); script_settled/workflow_settled branch on a step result. preview=true with issueId evaluates the payload with the real fire engine and writes nothing. Save returns { board, flow }; read flow.warnings after every change. Field requirements, verdicts, script/workflow semantics, preview fields and warning fixes: load the issue-ops skill (references/board-rule-save.md).',
  },
  {
    name: 'board_rule_delete',
    description: 'Delete a board automation rule. Requires confirm=true.',
  },
  {
    name: 'board_flow_get',
    description:
      "Read-only derived view of a board's declared flow: columns as nodes (with the first status_entered assign target and gates for run_script/run_workflow gate actions pinned to the column), run_settled rules as edges (source column or global, outcomes, verdict filter or null, set_status target or an in-place retry), scripts as the run_script steps (step, ruleId, phase, command, verdicts, statusKey and script_settled branches), workflows as the run_workflow steps (with workflow_settled branches), the mode (flow = the platform moves cards on settle, manual = cards move by issue_move) and actionable warnings about ambiguous or missing transitions, missing executors, dead script refs (script-dead-ref), duplicate script steps (script-duplicate-step), gate steps without script_settled branches (script-missing-branch) and workflow steps (workflow-dead-ref, workflow-duplicate-step, workflow-missing-branch). Gate columns wait on their gate instead of an agent run, so missing-executor, dead-end and missing-outcome are not reported for them; ambiguous-edge treats complementary has_label/has_not_label conditions on the same label as disjoint branches.",
  },
  {
    name: 'board_watchdog_set',
    description:
      'Create or update the board watchdog: a board-scope status_aged escalation policy (watched status set + notify/assign/set_status steps) for one board.',
  },
  {
    name: 'issue_create',
    description:
      'Create an issue (entry status unless statusKey) or an issues batch; assigneeActorId is canonical, assigneeAgentId deprecated; open blockers suppress firing (fireSuppressed). sourcePath binds the run location, clientKey is retry-safe per board, compact returns summaries. Batch returns { created, duplicates, issues, failed, warning? }; top-level fields are entry defaults. Fields, dependencies, worktrees and validation: issue-ops references/issue-create.md.',
  },
  {
    name: 'issue_move',
    description:
      'Move issues to any status of their board (transitions are free); accepts a moves batch. When the board declares an edge for the card\'s current column (a run_settled rule pinned with statusKey that carries set_status, visible in issue_board_list and issue_get.next.onSettle), the platform moves the card on settle — issue_move is the manual exception when no edge covers the outcome (or an explicit override). An edge may also filter on the run verdict recorded with issue_verdict, so one column branches on approved versus rejected without a move. A move by the card\'s own active run is a self-handoff: accepted, the target column resolves the next owner, the response reports dispatch.state="handoff" (dispatch.runId null) and the next run starts only after that run settles; no stopActiveRun parameter, and a move that would dispatch another agent while a run is active returns the active-execution conflict. Moving into a finished or cancelled status stops the active run and posts a Run stopped comment; a run moving its own card into a finished status is exempt, a cancelled status stops it too. Optional assigneeActorId override (people and agents) fires the new agent in a started status; assigneeAgentId is a deprecated agent alias; optional comment. Open blockers suppress agent firing without blocking the move; the result then names the blockers in fireSuppressed. Moving out of a column waiting on a gate cancels the active gate; preview reports blocked for an active gate, waiting for a resolved gate script or self-handoff.',
  },
  {
    name: 'issue_update',
    description:
      'Edit issue fields, labels, assigneeActorId ("unassign" clears; assigneeAgentId is a deprecated agent alias), startDate and dueDate ("clear"), parentIssueId (re-parent under an existing issue id, "clear" detaches to the top level, arbitrary depth, cycles rejected), or move between boards; accepts an updates batch. Location edits (sourcePath/branch/workspaceSubpath) are allowed for the card\'s own active run; another agent\'s active run conflicts. startDate is the planned start (ISO 8601 date-time with an offset or Z; a YYYY-MM-DD value means all-day in the organization timezone); dueDate stays the deadline that drives escalation at that exact instant. Changing assignee in a started column may start a run unless a running/unhandled script gate blocks it with blockedReason; explicit reassignment may bypass a settled failed script gate but never a running/unhandled script.',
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
      'Force a fresh dispatch attempt on a started-status issue (retry a suppressed/busy card without moving it); optional agentId override. As an explicit action it lifts the run cap once and may bypass a settled failed script gate. Returns { issue, outcome, retryAt, message } (fired/queued/thread-busy/waiting/failed); a running/unhandled gate returns failed with the card blocked and blockedReason even without an assignee; thread-busy retries automatically at retryAt.',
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
  {
    name: 'label',
    description:
      'Manage dispatch labels by action: list, create (one title or a labels batch) or delete (requires confirm=true; one labelId or a labelIds batch).',
  },
];

export const issuesCapability = definePack<IssuesCapabilityPorts, Record<string, unknown>>({
  name: 'issues',
  version: '1.0.0',
  description:
    'Issue boards: issue (get/list/comment/verdict) / issue_write (create) / issue_edit (update/move/archive/unarchive) / issue_dispatch (assign/escalate/nudge/redispatch) / issue_links (dependency_add/dependency_remove/attachment_add) / issue_board (list/source_list/flow_get/label_list/create/update/archive/delete/unit_set/status_add/status_update/status_remove/status_reorder/label_create/label_delete) / issue_board_rules (rule_save/rule_delete/watchdog_set) / legacy board*, issue_*, label and source_list tools (deprecated)',
  icon: 'issues',
  meta: {
    tools: metaTools.map(markLegacyIssueToolMetaDeprecated),
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => {
    const legacyTools = [
      ...createIssueTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      createIssueListTool({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createIssueLinkTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createIssueWorkspaceTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createIssueMetaTools({ issues: ctx.ports.issues, resolveScope: () => ctx.scope }),
      ...createBoardWatchdogTools({ watchdog: ctx.ports.watchdog, resolveScope: () => ctx.scope }),
    ];
    return {
      tools: [
        ...legacyTools.map(markLegacyIssueToolDeprecated),
        ...createUnifiedIssueTools(legacyTools),
      ],
      instructions:
        'Manage issue work through action-based tools: issue (get, list, comment, verdict), issue_write (create), issue_edit (update, move, archive, unarchive), issue_dispatch (assign, escalate, nudge, redispatch), issue_links (dependency_add, dependency_remove, attachment_add), issue_board (boards, columns, flow, labels, sources) and issue_board_rules (rules, watchdog). Legacy board*, issue_*, label and source_list tools remain supported but are deprecated; prefer the unified tools. Load the issue-ops skill for board work — planning, dispatch, board rules, edges, verdicts, escalation and workflow recipes — and follow it; each issue tool description states its own contract. Prefer batch inputs for bulk board edits. Never park a run on a wait signal for a dispatched issue: end the turn and subscribe to platform:issues:execution-settled for that issue instead.',
    };
  },
});
