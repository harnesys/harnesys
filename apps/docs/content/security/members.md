---
title: "Members and roles"
order: 3
description: "The people and agents directory, role presets, the full capability list, member invites, and membership management."
---

## People and agents

**Settings → Members** is a directory of everyone who can act in the organization. It combines two kinds of actors:

- **People** — user accounts with a membership row in this organization. Each has a login, display name, avatar/color, capabilities, unit and role in the organization structure, presence/last seen, and open work count.
- **Agents** — organization agents shown in the same directory. Agents do not have memberships or capabilities; they have an owner actor and are managed from the agent editor and capability settings. Agents cannot decide approvals.

The directory shows **Unit & role**, **Access**, **Last seen**, **Status**, **Open work**, and row actions. Owners/admins with `member.invite` see **Invite member** and the **Invites** panel; members with `member.manage` get **Manage access**, **Reset password**, and **Remove** actions on user rows. Users with `agent.manage` see **New agent** to open the agent marketplace, and can configure agents from the row menu. The Members page header actions appear only for the relevant capabilities; the people list is loaded when the user has `member.read`.

Organizations also have **Structure** (units, leads, deputies, reporting lines) and **Escalation policies** under **Organization** settings. Structure membership affects approval eligibility and membership departure cleanup; manage units and reporting lines from **Settings → Structure**.

## Roles and permissions

Roles are derived from the capability set on a membership: a capability set that exactly matches a preset is labeled with that role; any other set is **Custom**. The picker in **Invite member** and **Manage access** selects a preset or toggles individual capabilities; **Custom** clears the set so you can start from scratch. At least one capability is required for an invite or membership update.

The four presets from `ROLE_PRESETS`:

| Capability | Owner | Admin | Operator | Viewer | Label in UI |
| --- | --- | --- | --- | --- | --- |
| `org.read` | yes | yes | yes | yes | View organization |
| `org.update` | yes | yes | no | no | Edit organization |
| `org.delete` | yes | no | no | no | Delete organization |
| `member.read` | yes | yes | no | no | View members |
| `member.invite` | yes | yes | no | no | Invite members |
| `member.manage` | yes | yes | no | no | Manage member access |
| `fleet.read` | yes | yes | yes | no | View fleet |
| `fleet.invite` | yes | yes | no | no | Invite hosts |
| `fleet.manage` | yes | yes | no | no | Manage fleet |
| `host.promote` | yes | no | no | no | Promote relays |
| `desk.read` | yes | yes | yes | yes | View desk |
| `desk.write` | yes | yes | yes | no | Edit desk |
| `run.start` | yes | yes | yes | no | Start runs |
| `run.cancel` | yes | yes | yes | no | Cancel runs |
| `source.read` | yes | yes | yes | yes | View sources |
| `source.write` | yes | yes | yes | no | Edit sources |
| `secret.read` | yes | yes | no | no | Read secrets |
| `secret.write` | yes | yes | no | no | Edit secrets |
| `terminal.open` | yes | yes | yes | no | Open terminals |
| `terminal.open:ro` | yes | yes | yes | yes | View terminals |
| `agent.manage` | yes | yes | yes | no | Manage agents |
| `schedule.manage` | yes | yes | yes | no | Manage schedules |

The UI groups capabilities as Organization, Members, Fleet, Desk & runs, Sources, Secrets, and Automation. Role picker descriptions shown in the UI:

- **Owner** — full control, including deleting the organization and promoting relays.
- **Admin** — everything except deleting the organization and promoting relays.
- **Operator** — desk, runs, sources, terminal, agents and schedules.
- **Viewer** — read-only: organization, desk and sources.
- **Custom** — hand-picked capabilities.

### How capabilities are enforced

Capabilities are checked in use cases and guards (`authorize(principal, capability, { orgId })`). Explicitly checked capabilities in the server code include:

- `org.read` for organization lists, settings reads, capacity matrix, and activation.
- `org.update` for organization updates, organization settings, backups/database download, org-scoped add-on administration, escalation policy changes, feeds, and approval decisions by authority.
- `org.delete` for deleting an organization and for the last-owner guard.
- `member.read` for listing members and reading the audit log.
- `member.invite` for issuing, listing, and revoking member invites.
- `member.manage` for updating/removing members, resetting passwords, reading departure impact, and structure/department management.
- `fleet.read` for listing hosts, reading host jobs, and the hosts page.
- `fleet.manage` for creating/updating/deleting/checking/trusting/provisioning hosts, generating SSH keys, scanning keys, testing connections, running the doctor, and provisioning/restarting/updating/uninstalling fleet nodes, rotating tokens, and removing nodes.
- `host.promote` for host-wide add-on administration (the add-on host admin guard).
- `desk.read` / `desk.write` guards on desk routes; `desk.write` is required to create approvals through the generic approvals API.
- `run.start` / `run.cancel` for run start/cancel paths; `terminal.open` / `terminal.open:ro` for terminals and node tickets (full access implies read-only); `source.read` / `source.write` for host directory browsing and source content routes.
- `agent.manage` for agent creation and changes; `schedule.manage` for schedules; `secret.write` for generated SSH keys (the Vault endpoints themselves are session/org-membership guarded; see [Vault and secrets](/security/vault/#access-control)).
- Node principals are checked against the node action list, not user capabilities.

A request for another organization's path or a mismatched `X-Org-Id` header is rejected. Memberships are resolved on every request, so capability and membership changes take effect without re-issuing the access token.

## Inviting members

From **Settings → Members**, a member with `member.invite` clicks **Invite member**:

1. Pick a **Role** preset or hand-pick **Capabilities**. The default selection is the operator preset. The dialog shows the number of capabilities selected and requires at least one.
2. Click **Create invite**. The server creates a random invite code, stores its SHA-256 hash with the capabilities and expiry (24 hours), and writes an `invite_issued` identity audit row.
3. The dialog shows the one-time link `<origin>/accept?code=<code>`. Send it to the person. The link works once and expires in 24 hours.

The **Invites** panel on the Members page lists invites (up to 100) with role, creator, created time, expiry, and status (**Active**, **Expired**, **Accepted**). Active links can be copied again; active and expired invites can be revoked (`member.invite`), which writes `invite_revoked`. Accepted invites cannot be revoked. Invite acceptance and the resulting account/membership are described in [Accounts and sessions](/security/accounts/#invites).

## Membership settings

### Manage access

Select **Manage access** on a member row to open the access sheet. It shows the member's avatar, name, login, and current role, and lets you apply a preset or change individual capabilities. If the member is currently an owner and you narrow the set, the sheet warns: "This member has full owner access. Saving a narrower set removes the owner role." Saving requires `member.manage` and at least one capability, writes `member_updated` to identity audit, and refreshes the actor directory so presence and permissions reflect the change.

The last-owner guard blocks changing or removing the last member who has `org.delete`: grant `org.delete` to another member first.

### Reset password

**Reset password** generates a 20-character temporary password, updates the user's password hash, revokes all of the user's session families, writes `member_password_reset`, and shows the temporary password once. Tell the member to sign in with it and set a new password in **Settings → Account**. The current password stops working immediately.

### Removing a member

**Remove** opens a confirmation with the departure impact (see [Leaving as a member](/security/organizations/#leaving-as-a-member)). Requires `member.manage`. The member's access ends immediately; their account and history stay; their actor is marked departed in the organization and their assignments, units, and chat memberships are cleaned up as described in the departure dialog. If the removed membership was their last organization, all their sessions are revoked; otherwise they remain signed in to their other organizations. Re-inviting restores access.

### Invite and remove as the "People and agents" directory

Because people and agents share the directory, removing an agent from the directory uses the agent deletion flow (requires `agent.manage`), not membership removal; its owned cards and escalations are handled by the agent removal dialog. See [Agents](/agents/) for agent ownership and [Permission gates](/tools/permissions/) for how agent capabilities are gated separately from member capabilities.
