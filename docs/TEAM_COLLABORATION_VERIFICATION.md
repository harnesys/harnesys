# Team collaboration verification prompts (P1-P7)

Paste one block into a live agent thread on the dev stand. The blocks assume the current org, an existing
user session and the tools already enabled for that agent. They are verification prompts, not setup
instructions: no code, fixture, configuration, schema or browser changes. Where a check needs a second
principal, the operator supplies the existing session; never create users, tokens or credentials.

Common conventions:

- `ORG`, `BASE` (`http://127.0.0.1:47473`) and `TOKEN_A` / `TOKEN_B` are the existing stand values.
- REST calls use `Authorization: Bearer $TOKEN` and `Content-Type: application/json`.
- "A" and "B" are two active people; "C" is a third active person when the org has one; "V" is a viewer.
- A check that cannot run on the current data is reported `BLOCKED` with the reason; `BLOCKED` is not `PASS`.
- Every prompt ends with explicit pass/fail markers. Report each marker as `PASS`, `FAIL` or `BLOCKED`.

## P1 - actor directory

```
You are verifying P1 actors on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use the existing org and sessions; never create users or credentials.

1. Call org_directory with no filter and again with includeDelegates=true. Record every actor id, kind, displayName, status, listed-equivalent presence and units in actors, and the unit id/lead/memberCount in units.
2. Call GET /api/orgs/$ORG/agents and GET /api/orgs/$ORG/members with TOKEN_A. Compare active agents + active members with the org_directory actor count; allow the documented delegate exclusion in the default call and departed tombstones that are not active.
3. Check ids: each actor id appears once and no agent or member appears twice in the includeDelegates=true call. Call org_unit_get for one unit with members and confirm each member actor exists in org_directory with the same status.
4. Ask the operator for one more server boot only if a restart is already planned. After it, repeat step 1 and compare actor ids/counts. If no restart is available, mark the boot marker BLOCKED, not PASS.
5. Negative check: no actor with status active appears without an agent row or an active membership; no active person is missing from org_directory.

Pass markers: org_directory returns every active agent and active member once; units[].lead is an actor with kind user|agent; truncated is false or expected; actor ids and counts unchanged after the second boot; GET /agents and GET /members counts reconcile; no duplicate actor id.
Fail markers: an active agent/member is missing; a duplicate actor exists; a departed actor is listed as active; a unit member has no actor row; the second boot creates an actor; any check needs a code/fixture/config change.
```

## P2 - units, chain and viewer writes

```
You are verifying P2 structure on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use existing units and people. If a check needs a topology the org does not have, mark it BLOCKED and say why.

1. Pick a unit U with lead L and at least one other person P. Call org_unit_get for U and GET /api/orgs/$ORG/departments/$U/chain?mode=accountable. Record unit, lead, members[].role, parentChain and warning.
2. With an admin/owner session, PATCH /api/orgs/$ORG/departments/$U {"leadActorId":"<P>"}. Read org_unit_get U and the chain again: lead must be P. Restore the original lead L with the same call when done.
3. Negative cycle: if U has an ancestor G, PATCH G {"parentId":"<U>"} and expect 422 DEPARTMENT_CYCLE. If the tree has no parent/child pair, mark this check BLOCKED.
4. Negative write: with a viewer session V, PATCH /api/orgs/$ORG/departments/$U {"description":"viewer write"} and expect 403 with "member.manage capability is required"; then POST /api/orgs/$ORG/escalation-policies with a valid body and expect 403 with "org.update capability is required". Restore any successful write.
5. Read board owning unit: GET /api/orgs/$ORG/boards, pick one board, PATCH it with {"departmentId":"<U>"} as an owner, read it back and confirm departmentId=U. Restore the original departmentId. Negative: viewer PATCH /boards/:id returns 403 with "desk.write capability is required".
6. Negative team create: with viewer V, POST /api/orgs/$ORG/teams {"presetId":"<existing team preset id>","models":{}} must return 403 before preset validation with "desk.write capability is required"; no agents or board are created. If an operator with desk.write but without agent.manage exists, the same call must return 403 with "desk.write and agent.manage capabilities are required". A zero-rule preset is not exempt: the controller and use-case checks run before any board is created.
7. Negative agent CRUD: with viewer V, POST /api/orgs/$ORG/agents with a valid body must return 403 with "desk.write capability is required"; PATCH /api/orgs/$ORG/agents/<agent> must return 403; DELETE /api/orgs/$ORG/agents/<agent> must return 403. No agent is created, changed or deleted. If a custom writer role without agent.manage exists, POST returns 403 from the use case with "agent.manage and desk.write capabilities are required". Viewer GET /agents and GET /agents/<agent> must return 200.

Pass markers: lead change returns P; chain shows P in the lead step; cycle returns 422 DEPARTMENT_CYCLE; viewer structure write returns 403 "member.manage capability is required"; viewer policy write returns 403 "org.update capability is required"; board departmentId round-trips; viewer team create returns 403 and creates nothing; viewer agent create/update/delete returns 403 and changes nothing; viewer agent reads return 200; no 500.
Fail markers: the old lead remains after the change; a cycle is accepted; viewer write succeeds; board departmentId is ignored; viewer team create reaches preset/board creation; a zero-rule team bypasses the guards; viewer agent write succeeds or viewer agent read fails; a write changes unrelated units.
```

## P3 - notifications, inbox and approvals

```
You are verifying P3 notifications and approvals on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use existing A, B and V sessions. If there is no pending approval or run starter on the stand, mark that check BLOCKED.

1. As A, assign an issue to B with issue_assign target {kind:"actor",actorId:<B actor>}. As B call my_inbox action=list and record items[].kind/sourceKind/sourceId/readOnly/readAt/deliveredAt. As A call my_inbox and confirm no assignment item for that issue.
2. Negative SSE: open GET /api/events/watch with TOKEN_A and TOKEN_B (curl -N). Trigger one new personal notification for A (assign another issue to A from B). A must receive a notification frame; B must receive no frame for A's item and no approval frame. Close both streams.
3. Approvals: GET /api/orgs/$ORG/approvals as B. For a pending approval started by B, POST /api/orgs/$ORG/approvals/:id/decide {"decision":"approve"} must succeed when B is the target/starter. As A (not target/owner/lead/org.update) the same decide must return 403 APPROVAL_FORBIDDEN. As an agent actor decision path, confirm the result is 403 and no decision_seq change.
4. Legacy fallback: find an approval with target_actor_id null. A desk.write holder can decide it; a viewer gets 403 APPROVAL_FORBIDDEN. Do not backfill or edit the row.
5. Org notice: create/find one notification with recipient_actor_id null. It appears read-only in A's inbox, is absent from A's unread count and cannot be marked read with POST /api/orgs/$ORG/inbox/notifications/:id/read (404 INBOX_ITEM_NOT_FOUND).
6. Negative approval create: with viewer V, POST /api/orgs/$ORG/approvals with a valid body must return 403 with "desk.write capability is required". With a token for another org, the same call must return 403 from OrgAccessGuard. No approval row is created. The addon host `approvals.request` path is unchanged; do not call it from this check.
7. Eligible behind ineligible: as B, GET /api/orgs/$ORG/approvals?limit=1 and GET /api/orgs/$ORG/inbox?kind=approval&limit=1. If the store has at least one newer pending approval B cannot decide and an older one B can, the result must contain B's eligible approval, not an empty/short page caused by applying the limit before eligibility. If no such pair exists, mark this check BLOCKED.

Pass markers: B has the assignment item and A does not; B's SSE stream has no A item; eligible decide returns 200 and decision_seq increments once; ineligible decide returns 403 APPROVAL_FORBIDDEN and decision_seq unchanged; legacy null-target row is decidable by desk.write; org notice is readOnly true and not acknowledged; viewer/foreign POST approval returns 403 and creates nothing; the eligible-behind-ineligible page contains the eligible approval.
Fail markers: A and B both see the item; B receives A's frame; an ineligible user decides; an agent decides; a null-target approval is not decidable by desk.write; org notice disappears from the inbox; viewer/foreign approval create succeeds; the list returns only ineligible rows because the limit was applied first.
```

## P4 - assignment, dispatch and compatibility

```
You are verifying P4 assignment and dispatch on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use existing issues and actors. Never delete a real agent; run the departure check only on an agent the operator explicitly marks disposable, otherwise mark it BLOCKED.

1. Pick an open issue I on a non-started column and a person B. Call issue_assign {issueId:I,target:{kind:"actor",actorId:<B>}}. Read issue_get I: assignee.id=B, assigneeKind="user", dispatch.kind="human", dispatch.runId null; GET /api/orgs/$ORG/issues/I/assignments shows one new row with reason manual and to_actor_id B. Confirm no issue execution/run was created.
2. Move I to a started column with an active agent member A (issue_move or PATCH /api/orgs/$ORG/issues/I/status). Call issue_assign target {kind:"actor",actorId:<A agent actor>}. Read issue_get I: dispatch.kind="agent" and dispatch.runId non-null (queued/running/...); exactly one new ledger row. Negative: assigning over an active run without stopActiveRun returns 409 CONFLICT details.code IssueHasActiveRun.
3. Same-actor repeat: issue_assign B again (or A if still assigned) must be a no-op: no new ledger row, no notification, dispatch unchanged.
4. Compatibility: issue_list with assigneeAgentId=<agent id> returns the same items as assigneeActorId=<agent actor>; issue_move with assigneeAgentId also resolves the agent actor. issue_get still returns derived assigneeAgentId (null for a person) but canonical assignee.id/kind are correct.
5. Departure (only with a disposable agent): delete it. Its open cards become unassigned, their issue_get dispatch.kind is "none", and the latest issue_assignments row has reason "departure" with from_actor_id = deleted agent actor. Archived agents keep their cards and show dispatch.state blocked.
6. Negative: issue_nudge or issue_redispatch on a person-assigned card returns 409 CONFLICT details.code IssueAssignedToHuman and starts no run.

Pass markers: person assignment => dispatch.kind human, runId null, no execution; agent assignment in started => runId non-null; one ledger row per change; same-actor repeat adds none; active-run guard returns IssueHasActiveRun; old alias filters the same; departed agent leaves reason departure; nudge/redispatch on human card returns IssueAssignedToHuman.
Fail markers: a person assignment starts a run; an agent assignment does not start in a started column; two ledger rows for one change; active run is replaced silently; old alias returns a different set; departure leaves a dangling assignee.
```

## P5 - escalation

```
You are verifying P5 escalation on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use existing policies/cards. If no started unassigned card or pending approval exists, create no fixtures and mark the missing check BLOCKED.

1. Pick a started, unassigned card I. Call issue_escalate {issueId:I} to preview. Record preview.event, policy.id, anchorAt, step.position/targets/action, targets[].id and options. Fire with issue_escalate {issueId:I,fire:true,confirm:true}. Read GET /api/orgs/$ORG/escalation-events?subjectKind=issue&subjectId=I: exactly one row for the current step+anchor, state done|claimed|skipped|failed, targetActorId = the resolved lead.
2. Read the lead's inbox (my_inbox or GET /inbox as the lead): one escalation notification for that event, kind "escalation", sourceKind "issue", sourceId=I. A second actor sees no such item.
3. Fire the same issue again: issue_escalate with fire=true, confirm=true returns no pending step (reason + options), and the event list still has one row for that step+anchor. This is the once-per-anchor claim.
4. Negative backlog: pick a backlog, unassigned card J. issue_escalate {issueId:J} reports event null or issue.unassigned with no applicable step; fire with confirm=true fires nothing and adds no event row.
5. If a due started card exists (anchor older than the policy step), wait for one 30 s sweep (no polling from the agent), then confirm the same single event/notification. If none exists, mark sweep=BLOCKED; manual fire still covers the claim path.
6. Optional approval escalation: a pending approval past its policy step produces one escalation notification to the target; a decided approval stops.
7. Disabled child fallback: find an enabled org policy and a child-unit policy for the same event. Pick a fresh started issue J in that child unit with no escalation event for its current anchor. PATCH the child policy {"enabled":false} as an owner, then issue_escalate {issueId:J} for that event. preview.policy.id must be the org policy and preview.policy.departmentId null; no child step fires. Restore the child policy {"enabled":true}. If no such child/org pair or fresh issue exists, mark this check BLOCKED.

Pass markers: preview names the policy, step and target; one event per step+anchor; one escalation notification for the target and none for another actor; second fire adds no event; backlog card adds no event; event targetActorId equals the preview target; disabled child policy falls through to the enabled org policy.
Fail markers: two events for one anchor; a backlog card escalates; a second fire creates a notification/event; the event has no target; the lead receives duplicate notifications; a disabled child policy still shadows the org policy; any check edits a policy or fixture to force the result.
```

## P6 - threads, mentions and visibility

```
You are verifying P6 chat on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use existing A, B, C and V sessions and one agent. Do not delete or rewrite legacy threads.

1. Legacy thread: list threads as A and as B with threads_list / GET /api/orgs/$ORG/threads. Pick a legacy chat/issue/schedule/webhook thread with visibility "org". Both A and B can open it (threads_history or GET /api/orgs/$ORG/threads/:id) and see the same transcript; no 403.
2. Private chat: POST /api/orgs/$ORG/threads/dm with TOKEN_A {"actorId":"<B actor>"}. Read the returned thread: kind "direct", visibility "members", members contain A and B. As C (non-member) GET /api/orgs/$ORG/threads/:id returns 403 THREAD_FORBIDDEN and no transcript. Negative SSE: C's /api/events/watch receives no thread-events frame for it.
3. Agent chats coexist: POST /api/orgs/$ORG/threads twice with {"agentId":"<agent>","kind":"chat"} as A. Two distinct thread ids, both kind chat, both visibility members, each with one agent member. POST /api/orgs/$ORG/threads/dm with the same agent returns the latest chat, not a third one.
4. Mention: create/find a group thread with A, B and one agent. Send a message with mentionedActorIds ["<B actor>"] (POST /api/orgs/$ORG/threads/:id/send or /runs). B's inbox contains a mention item (kind "mention", sourceKind "thread", dedupe_key mention:<messageId>:<B actor>) and A does not; an agent mention starts the agent only.
5. Viewer read state: with V session PATCH /api/orgs/$ORG/threads/:id/read-state {"muted":true} returns 200, summary.mutedAt non-null and summary.lastSeenAt unchanged; PATCH {"read":true} advances lastSeenAt and clears unread. Negative: V POST /api/orgs/$ORG/threads/:id/send returns 403 with "desk.write capability is required".
6. Negative mention: mentionedActorIds containing an actor who is not a member returns 422 MENTION_TARGET_NOT_MEMBER and stores no message/run. A direct thread is idempotent: the same pair returns the same id and does not duplicate members.
7. Negative chat creation: POST /api/orgs/$ORG/threads {"kind":"chat"} without agentId returns 422 THREAD_MEMBER_INVALID with "a chat thread requires an active agent"; repeat with an archived or inactive agentId and expect 422 naming the inactive agent. No thread is created. POST /threads/dm with the same archived agent also creates no chat.

Pass markers: legacy org thread opens for both A and B; non-member C gets 403 THREAD_FORBIDDEN and no frame; two agent chats have different ids; DM returns the same id for the same pair; B gets one mention notification and A none; viewer mute/read works but viewer send returns 403; non-member mention returns 422 and stores nothing; agentless or inactive-agent chat creation returns 422 and creates no thread.
Fail markers: a legacy thread returns 403 for an org member; C reads the private thread or receives its frames; the second agent chat reuses the first; a duplicate DM is created; a non-member mention is stored; viewer send succeeds; a chat is created without an active agent.
```

## P7 - addon inbox targets and unresolved targets

```
You are verifying P7 addon targets on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use the automations pack and an installed trigger add-on or a platform subscription. Delete only the trigger you create; do not alter existing automations.

1. Learn the catalog with automation_events. Pick an event that can be produced by a normal action (for example platform:issues:*). Use automation_create with no addonId/kind, config {"events":"<event glob>"} and target {"channel":"inbox","recipient":{"departmentId":"<unit U>","targetKind":"department-lead"}}. Record instanceId and automation_get target.
2. Trigger the event normally (for example issue_create on a board). Read automation_fires for instanceId: outcome "notified", reason names the target and runId is null. Read the unit lead's inbox (GET /inbox or my_inbox): exactly one personal notification for the event, recipient_actor_id = lead actor, readOnly false. Another actor sees none.
3. Negative unresolved target: automation_create with target {"channel":"inbox","recipient":{"departmentId":"00000000-0000-4000-8000-000000000000","targetKind":"department-lead"}} must fail at save with an error result naming the missing unit and the fix ("pick an existing unit" or equivalent); via REST the same body is 422 invalid_params. No instance is created.
4. Negative removed target: if the operator marks a disposable member/unit, point a trigger at it, then remove it; a later fire must fail explicitly with a named reason, not silently deliver to nobody. Otherwise mark BLOCKED.
5. Cleanup: automation_delete the created instance with confirm=true. Do not leave a live trigger pointing at the test target.

Pass markers: automation_create accepts a unit-lead inbox target; automation_fires outcome "notified"; lead inbox has one personal notification and another actor none; unresolved department id fails at save (tool error or 422) naming the fix and creates no instance; cleanup removed the instance.
Fail markers: a unit-lead target saves but delivers to the org notice; the lead receives zero or duplicate notifications; another actor receives it; an unresolved target saves silently; a trigger remains after cleanup.
```

## P8 - org-admin master configuration pack

```
You are verifying the org-admin master pack on the dev stand. Do not change code, fixtures, configuration or the schema; do not open a browser. Use the existing org, people, boards and sessions. The agent running this block must have org-admin, directory and issues granted; if a tool is absent, report BLOCKED instead of substituting another surface. Prerequisite: the master agent must run on the host; a fleet-placed master has no org_* tools and reports `pack "org-admin" is not registered by the host` (move it to the host or remove the pack, then report BLOCKED). Create only disposable units/policies named with a "verify-" prefix and delete them at the end. Never remove a real person or the last owner.

1. Structure: call org_directory and pick an existing root unit R. Call org_unit_create with a unique name "verify-org-admin", parentId:R and a lead actor from R. Read it with org_unit_get and org_unit_chain mode=accountable. Update it with org_unit_update {description:"verify"} and add one existing person as deputy with org_unit_member_add role:"deputy". Record its departmentId. Negative cycle: call org_unit_update on R with parentId:<verify unit> and expect 422 DEPARTMENT_CYCLE. Restore nothing on R.
2. Lead/deputy: add a second existing person as deputy, then call org_unit_member_update on the first deputy to make it role:"lead"; read org_unit_get: exactly one lead and the former lead is a member. Remove the new lead membership with org_unit_member_remove; read again: the remaining active deputy is promoted. Do not leave the unit leaderless at cleanup.
3. Primary unit: pick one person P and record P's current primary unit from org_directory. Call org_actor_primary_unit_set {actorId:<P actor>,departmentId:<verify unit>}; read org_directory and confirm exactly one isPrimary=true at the verify unit. Restore P's original primary unit (or null) with the same tool.
4. Board owning unit: call issue_board_list, pick one board B with a started issue and record its departmentId. Call org_board_unit_set {boardId:B,departmentId:<verify unit>}; read issue_board_list and confirm the value. Keep it until step 8 so the fallback check has a subject.
5. Policy: call org_escalation_policy_list and find an enabled org policy for event issue.stalled. Call org_escalation_policy_create {name:"verify-org-admin",departmentId:<verify unit>,event:"issue.stalled",steps:[{afterMinutes:5,target:{kind:"department-lead",departmentId:<verify unit>},action:{kind:"notify"}}]}. Preview it with org_escalation_policy_preview and confirm the target resolves or carries an actionable reason. Record policyId.
6. Disabled fallback: call org_escalation_policy_update {policyId:<created>,enabled:false}; read org_escalation_policy_list: the unit policy is disabled and the org policy for issue.stalled is still enabled. Pick a fresh started issue J on board B with no escalation event for its current anchor; call issue_escalate {issueId:J} (preview only) and confirm preview.policy.id is the org policy and preview.policy.departmentId is null. If no such issue exists, mark that sub-check BLOCKED, not PASS.
7. Member role: call org_member_list and find the only active person holding org.delete (the last owner). Call org_member_update {userId:<last owner>,capabilities:["org.read","desk.read"]}. It must be refused with an actionable last-owner message; read org_member_list and confirm the capabilities are unchanged. Negative viewer: with TOKEN_V call PATCH /api/orgs/$ORG/departments/<verify unit> {"description":"viewer"} and PATCH /api/orgs/$ORG/members/<userId> {"capabilities":["desk.read"]}; both must return 403 (member.manage capability is required). Do not change any real role.
8. Cleanup: call org_escalation_policy_delete {policyId:<created>,confirm:true}, restore board B's original departmentId, restore P's primary unit if step 3 did not, and call org_unit_delete {departmentId:<verify unit>,confirm:true}. Read org_escalation_policy_list and org_directory: the verify policy and unit are absent, and the org issue.stalled policy remains enabled.

Pass markers: the verify unit is created with the intended parent and lead; promoting a new lead leaves exactly one lead; removing a lead promotes a deputy; primary unit round-trips with exactly one primary; board departmentId round-trips; the unit policy previews with resolved targets and effectiveFrom set; disabling it keeps the enabled org policy as the winner for the unit (or that sub-check is BLOCKED); last-owner update is refused and capabilities are unchanged; viewer structure/member writes return 403; cleanup removes the unit and policy and leaves the org fallback enabled.
Fail markers: a cycle is accepted; two leads or two primaries exist; a departed/inactive actor is added; board owning unit ignores the value; a second policy is created for the same event/scope; a disabled unit policy still wins; last-owner update succeeds; viewer write succeeds; the verify unit or policy remains after cleanup; any check needs a fixture, code or config change.
```
