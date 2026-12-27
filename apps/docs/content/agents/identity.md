---
title: "Identity"
order: 3
description: "Name, avatar, role, instructions, directory visibility, and ownership of an agent."
---

## Name and avatar

The identity pane starts with the preview tile, **Name**, and **Role**, followed by **Primary unit**, **Owner**, avatar controls, and **Instructions**.

- **Name** is trimmed and required; it must be unique within the organization. Renaming an agent updates the actor directory and refreshes thread labels. The server rejects empty names and names already used by another agent.
- **Role** is free text and defaults to `Operator`. It appears on agent cards, presets, and the directory; it does not grant capabilities.
- **Avatar style** is one of:
  - **Initials** — derived from the name (for example `AG` for an empty name) tinted by the avatar color.
  - **Mascot** — one of `cyclops`, `visor`, `cat` (Cat Bot), `orbit`, `capsule`, `sleepy`, `target`, `bunny`. Mascots animate in the floating chat and thread header and stay still elsewhere. Legacy mascot ids saved earlier (`robot`, `alien`, `ghost`, `blob`, `owl`, `jelly`, `fox`, `wisp`, `sprout`, `moth`, `squid`, `ufo`) are normalized to current values on read.
  - **Image** — an uploaded PNG, JPEG, or WebP up to 10 MB. The browser center-crops it to 256×256 and stores it as a `webp` data URL in `config.avatar`. Without an image, Image mode falls back to Initials.
- **Avatar color** picks an entity color name (`red`, `orange`, `yellow`, `green`, `blue`, `purple`, `magenta`, `cyan`, `pink`, `azure`) or a custom `#rrggbb`. It tints the background, initials, and mascot.

Stored in `config` as `avatarMode`, `avatarEmoji`, `avatar`, and `color`. The server validates `avatarMode` against `image | emoji | initials` and `avatarEmoji` against the eight current mascot ids (`avatarMode must be one of: ...`, `avatarEmoji must be one of: ...`). The actor directory receives the image only when the mode is Image; otherwise the avatar is cleared and the directory avatar displays initials/mascot with the agent color.

## Role, primary unit, and ownership

The identity tile also holds two organizational links:

- **Primary unit** sets the agent's primary membership in an organization unit (department kind division/department/team/squad). The picker lists unit name, kind, and lead. Clearing it shows "No department". Selecting a unit updates the agent actor's primary membership; secondary memberships are edited in Settings → Structure. The primary unit determines the agent's `departmentId` and is used as the owning unit for escalation targets such as `subject-lead` and `assignee-department-lead`. See [Teams, departments, and structure](/agents/teams/).
- **Owner** picks an active person actor (the list shows only active users; "No active people" when none exist). The owner receives approval requests when another agent asks to change this agent, appears in runtime team context, and can be referenced by ownership-based escalation. If the stored owner is departed, the picker warns "Owner departed; pick an active person." Server-side validation requires a person actor, not an agent, and an active status:
  - `agent owner actor not found`
  - `agent owner must be a person, but actor ... is an agent; use the agent's owner actorId instead`
  - `agent owner X is departed; pick an active person actorId from org_directory`

When an agent is created without an explicit owner, the creating person's actor becomes the owner. An agent principal creating an agent leaves the owner empty unless one is supplied. A change request from another agent to an agent with no owner or a non-active owner is rejected until the owner is set.

## Instructions

**Instructions** is a multi-line text field ("System prompt for this agent"). The note under it states: "Injected into every conversation thread as the system prompt."

At runtime the stored text is registered as prompt key `main` and inserted into the system prompt after the platform core conduct, followed by enabled pack instructions, context notes, guidance, runtime details, and the tool list. It is not the only text the model sees: see [Prompts and instructions](/agents/prompts/) for the full assembly order, prompt variables, and how mode instructions are attached outside the system prompt. The instructions field accepts up to the textarea's practical length; no separate maximum is enforced on the agent record itself. `agents_manage` updates instructions directly; capability changes are handled through `agent_change_set`.

## Visibility

There is no per-agent private/public switch. Visibility is derived from agent kind, status, and organization membership:

- **Status** is `active` or `archived` on the agent record. Archiving maps the agent actor to `inactive` in the directory; lists and runnable-agent checks treat only active agents as available. The Studio dialog has no status control; status is changed through the API or agent tools.
- **Directory listing.** When an agent actor is synced, `listed` is `true` only for top-level agents (`parentId === null`) that are not ephemeral eval-lab agents. Delegates are active actors but unlisted in the general directory; they are reachable through their parent's roster and the Subagents pane.
- **Roster scope.** `agents_list` returns top-level organization agents and the caller's own delegates; other agents' subagents are hidden unless scope `all` is requested. In Studio, every top-level agent appears in the organization's agent list; a parent's Subagents pane shows its direct delegates plus plugin-supplied agents.
- **Plugin agents** are runtime-only roster entries (`level: "plugin"`), visible when the plugin is enabled, with no stored organization record to configure.

## Ownership in practice

Ownership and change control are separate from unit leadership:

- An agent's owner is a person; a unit's lead can be a person or an agent. An agent can lead a unit, own nothing, and be owned by a person at the same time.
- Self-service capability changes require **Self-administration** enabled on the agent (under Capabilities → Tools → agent pack settings). Without it, `agent_change_set` on the agent fails with "self-administration is disabled for this agent". With it, a self narrowing or an exact undo applies immediately; an expansion still becomes a pending approval.
- Changes to a *different* agent always require that agent's active owner approval. The approval parks the requesting run, and the owner's decision starts a new run with the updated capabilities.
- Deleting an agent departs its actor and removes memberships while leaving its threads' project folder on disk. Deletion impact views list open assignments, units, threads, active runs, subagents, and escalation steps that point to the agent before deletion.

For organization roles and capabilities see [Members](/security/members/); for unit membership and accountability chains see [Teams, departments, and structure](/agents/teams/).
