---
name: find-skills
description: Helps users discover and install agent skills when they ask questions like "how do I do X", "find a skill for X", "is there a skill that can...", or express interest in extending capabilities. This skill should be used when the user is looking for functionality that might exist as an installable skill.
when_to_use: 'Use when the user asks "how do I...", "find a skill for...", "is there a skill...", wants to extend agent capabilities, search skills.sh, or install/create a reusable skill from a git repo; load before skills with action search, install or create. Not for one-off tasks.'
---

# Find Skills

This skill helps you discover and install skills for the current organization using
the `skills` tool with actions `search`, `install`, and `create`.
If those tools are missing for you, ask the user to grant them in the agent settings;
in a sandboxed delegate there is no user — return the missing tools and setup step to
your parent instead of blocking on a question.

**No interactive `ask_user`:** a spawned delegate cannot call `ask_user` directly. Permission
asks (tool policies such as `tool:write_file` or `tool:fetch`) pause the delegate and post an approval card in the
owning thread; that covers what needs a user decision. When a step below says to ask the user,
either proceed with the safe default (no install) or put the options and the needed decision in
your final report for the parent.

## When to Use This Skill

Use this skill when the user:

- Asks "how do I do X" where X might be a common task with an existing skill
- Says "find a skill for X" or "is there a skill for X"
- Expresses interest in extending agent capabilities
- Wants to search for tools, templates, or workflows

## Step 1: Search the Registry

Call `skills` with `action: "search"` and a specific `query` ("react performance", "pr review",
"changelog"). The registry is skills.sh; results are ranked by installs.

If the search is degraded or returns nothing useful, fall back to installing
directly from a repository URL the user provides.

## Step 2: Present Options

Do not install based on search results alone. Present the top options with:

1. The skill name and what it does
2. The install count — prefer skills with 1K+ installs, be cautious under 100
3. The source — well-known orgs (`vercel-labs`, `anthropics`, `microsoft`) are more
   trustworthy than unknown authors; check the repository if unsure

Let the user pick, then proceed. In a sandboxed delegate, return the ranked options
and the recommended one to the parent without installing anything.

## Step 3: Install

Call `skills` with `action: "install"` and `source` as a git URL or GitHub `owner/repo` shorthand,
plus the optional `ref`:

- Repo has one skill → just `source` is enough.
- Repo has several skills → pass `skill: "<name>"` for one, or `all: true` to
  install every candidate. If you omit both, the tool returns the candidate list
  instead of installing — pick with the user and call again with `skill`.
- Installing a `skill` name from search results works: the name is matched against
  the repository's skill directories.

Notes:

- Skills install into the **organization** skill directory and enter the org registry
  after a reload. Under the default `open` skills policy every org-visible skill is
  loadable by every agent; under `restricted` the name must also be in the agent's
  `skills` allowlist (`agent_change_set` or the agent editor).
- On a top-level run at autonomy below 3 the install goes through an approval prompt —
  the user confirms it. A sandboxed delegate's missing `tool:skills` allow policy (or `tool:fetch` for search) posts the
  same approval card in the owning thread; without a live approval channel the call settles
  with `delegated_ask`. Do not retry repeatedly while waiting.
- The search registry is read-only metadata; installation always goes through the
  repository's git content, so what lands in the org is what the repo contains.

## Step 4: No Skill Found — Create One

If nothing suitable exists and the workflow is reusable, offer to create it with
`skills` with `action: "create"` (`name` in kebab-case, one-sentence `description`,
`whenToUse`, and the full markdown `instructions`). Ask the user what the skill
should cover and write the instructions from the conversation; in a sandbox, return
the proposed skill name, description and outline to the parent instead of creating it
on your own.

Example reply:

```
I searched for skills related to "xyz" but didn't find a good match.
I can help with this task directly right now, or create a reusable "xyz-helper"
skill for your organization so it's available next time. Which do you prefer?
```

## Browsing the Web

For interactive research (comparing skills.sh pages, reading a repository README,
checking stars and recent activity), use the `browser` tool and
load the `browser` skill for its commands. There is no `agent-browser` tool.
