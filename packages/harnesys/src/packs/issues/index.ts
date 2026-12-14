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
          'Create or update a board automation rule (trigger -> conditions -> actions; conditions: has_label, has_not_label, has_priority, has_type, has_open_blockers). Omit ruleId to append a new rule; pass ruleId to update. A run_settled trigger may name the source column (statusKey) and filter on the run verdict (verdicts) or on the absence of one (noVerdict: true, mutually exclusive with verdicts), so one column can branch on approved versus rejected versus no result after settle.',
      },
      {
        name: 'board_rule_delete',
        description: 'Delete a board automation rule. Requires confirm=true.',
      },
      {
        name: 'board_flow_get',
        description:
          "Read-only derived view of a board's declared flow: columns as nodes (with the first status_entered assign target), run_settled rules as edges (source column or global, outcomes, verdict filter or null, set_status target or an in-place retry), the mode (flow = the platform moves cards on settle, manual = cards move by issue_move) and actionable warnings about ambiguous or missing transitions and executors.",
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
          'Move issues to any status of their board (transitions are free); accepts a moves batch. When the board declares an edge for the card\'s current column (a run_settled rule pinned with statusKey that carries set_status, visible in issue_board_list and issue_get.next.onSettle), the platform moves the card on settle — issue_move is the manual exception when no edge covers the outcome (or an explicit override). An edge may also filter on the run verdict recorded with issue_verdict, so one column branches on approved versus rejected without a move. A move by the card\'s own active run is a self-handoff: accepted, the target column resolves the next owner, the response reports dispatch.state="handoff" (dispatch.runId null) and the next run starts only after that run settles; no stopActiveRun parameter, and a move that would dispatch another agent while a run is active returns the active-execution conflict. Moving into a finished or cancelled status stops the active run and posts a Run stopped comment; a run moving its own card into a finished status is exempt, a cancelled status stops it too. Optional assigneeActorId override (people and agents) fires the new agent in a started status; assigneeAgentId is a deprecated agent alias; optional comment. Open blockers suppress agent firing without blocking the move; the result then names the blockers in fireSuppressed.',
      },
      {
        name: 'issue_update',
        description:
          'Edit issue fields, labels, assigneeActorId ("unassign" clears; assigneeAgentId is a deprecated agent alias), startDate and dueDate ("clear"), parentIssueId (re-parent under an existing issue id, "clear" detaches to the top level, arbitrary depth, cycles rejected), or move between boards; accepts an updates batch. startDate is the planned start (ISO 8601 date-time with an offset or Z; a YYYY-MM-DD value means all-day in the organization timezone); dueDate stays the deadline that drives escalation at that exact instant.',
      },
      {
        name: 'issue_assign',
        description:
          'Assign an issue to an actor, a unit lead, or the assignee unit lead; returns the resolved assignee and dispatch state. stopActiveRun must be explicit to replace an active run.',
      },
      {
        name: 'issue_escalate',
        description:
          'Preview the applicable escalation policy, anchor, next step, resolved targets and an advance option for a blocked step; fires only with confirm=true (fire=true without confirm is refused). advance=true with confirm skips unresolved earlier steps, audits them as manual-skip and fires the next resolvable step; it never skips a claimed/in-flight step. A step already claimed by the scheduled sweep returns a retryable ESCALATION_STEP_IN_FLIGHT conflict (retry/reassign). A no-pending-step result names the reason and offers reassignment.',
      },
      {
        name: 'issue_archive',
        description:
          'Archive issues to hide them from the active board (restore with archived=false); accepts an issueIds batch. Archived issues stay readable via issue_get or issue_list includeArchived=true.',
      },
      {
        name: 'issue_nudge',
        description:
          'Re-fire the assigned agent on issues in a started status (after edits); refuses a card blocked by a rule guard (use issue_redispatch to force). Accepts an issueIds batch.',
      },
      {
        name: 'issue_redispatch',
        description:
          'Force a fresh dispatch attempt on a started-status issue (retry a suppressed/busy card without moving it); optional agentId override.',
      },
      {
        name: 'issue_get',
        description:
          "Full issue view: comments, subtasks, dependencies, attachments and board automation rules. assignee is {id, kind, displayName}; dispatch names the run state explicitly (agent state may be handoff: the run moved the card and the next run waits for settle). sourcePath is the absolute source root on this host, worktree is {branch, path}; attachments carry source name, source root and relative path. lastRun is the latest settled execution with its outcome and verdict (null when the run recorded no verdict). next.onSettle lists the settle rules that match the card's current column; a rule with a set_status action is the edge that moves the card and names its targetStatusKey (null when the rule only re-assigns in place), verdicts is null without a verdict filter (a verdict-filtered edge fires only for a listed verdict and is listed even before one exists), noVerdict is true only for an edge that fires when the run recorded no verdict (mutually exclusive with verdicts), a pinned edge applies only to its source column and a card moved mid-run does not fire another column's edges.",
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
    notes: () => [
      {
        tag: 'issue-workflow',
        text:
          'When planning work for issue boards, dispatching agents through issues, or setting up board automation, load_skill("issue-ops") for the dispatch cycle and workflow recipes (available when the skill is enabled for this agent). ' +
          'Wire columns with board_rule_save so issues fire the right agent on entry. Every board_rule_save and board_rule_delete response carries flow.warnings for the board settle graph after the change: in flow mode the pipeline is ready only when warnings is empty, so fix every warning before relying on the pipeline (board_flow_get shows the same audit with nodes and edges). Cover every run outcome on each started column (completed, failed, budget-exhausted, cancelled) or declare an intentional in-place rule; run board_rule_save with preview=true on a real card before the first live run; add a watchdog or an automation subscription on platform:issues:execution-settled so a stranded card is visible. ' +
          'Escalation is level-triggered: issue_escalate previews the policy and next step, and only fires with confirm=true; advance=true skips a blocked step on explicit request and is audited as manual-skip but never skips a claimed/in-flight step; a scheduler-claimed step returns a retryable ESCALATION_STEP_IN_FLIGHT conflict; when no step is pending it names the reason and suggests reassignment instead of firing. ' +
          'For bulk board edits use batch inputs instead of repeated single calls: issue_move moves, issue_comment comments, issue_update updates, issue_create issues, issue_dependency links, issue_nudge issueIds, issue_attachment_add attachments, label_create labels, label_delete labelIds; batch results report per-entry failures. ' +
          "Wait signals are DEPRECATED: do not park this run for a dispatched issue. End the turn and create an automation event subscription on platform:issues:execution-settled with filters: '{\"issueId\": \"<issueId>\"}' targeted at this thread (automation_create without addonId/kind); the fire starts a new run with the full thread history. Legacy: wait with signal: 'issue:<issueId>' (optional timeoutMs bounds the wait, default 30 min) resumes when the issue's latest execution is no longer active, otherwise it continues until timeoutMs expires.",
      },
    ],
  }),
});
