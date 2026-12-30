---
title: "Quick start"
description: "Walk through first launch: license acceptance, owner account, organization creation, provider connection, model attachment, agent preset, first thread, and approvals."
order: 4
---

# Quick start

This walkthrough follows the actual UI screens and API checks in the desk.

## Install the app

Choose one:

- **Desktop app** — download the release for your OS and open it. It starts a bundled host
  sidecar on `127.0.0.1:47474` if one is not already running. See
  [Desktop app](/install/desktop/).
- **Docker** — run the unified image + PostgreSQL stack and open port `8080` through your TLS
  proxy. See [Docker and Compose](/install/docker/).
- **Server binaries** — run `harnesys-host` plus `harnesys-web` (or just the host for API-only
  use). See [Server binaries](/install/server/).

Before the desk loads, the UI checks the host's EULA status with retries while the host boots.
If the host cannot be reached it shows **Cannot reach the Harnesys service** with a **Retry**
button.

## Sign in and create an organization

1. **Accept the License Agreement.** The **License Agreement** screen shows the current agreement
   version. Tick **I have read and accept the License Agreement**, then click **Accept and
   continue**. On the desktop app, **Decline** exits; in a browser it keeps the app locked until
   you review and accept.
2. **Create the owner account (first run only).** When the host has no users, the session gate
   opens **Create the owner account**. Enter **Login**, **Name** (defaults to the login), and
   **Password**; click **Create owner account**. The password is stored as an argon2id hash in the
   host identity database. Owner setup is loopback-only: on a headless deployment, set
   `OWNER_PASSWORD` (and optionally `OWNER_LOGIN`, `OWNER_NAME`) before first boot so the host
   creates the owner itself, or reach the UI through the bundled web process on the same
   machine. Successful setup signs you in and proceeds to the organization step. On later visits
   when an owner already exists, `/signup` redirects to **Sign in to Harnesys**, where you enter
   **Login** and **Password**.
   - If the account has two-factor authentication, the next screen asks for an authenticator or backup code.
   - `INVALID_CREDENTIALS` shows **Invalid login or password**.
   - `ACCOUNT_LOCKED` shows **Account locked — retry in Ns** when a retry time is provided.
   - A non-loopback owner-init request shows a permission error.
3. **Choose how to start.** With no organizations yet, the first-run gate appears with two
   choices:
   - **Create organization** — this machine becomes the relay. Click it, enter an **Organization
     name** (required; shown in the org switcher) and optionally a **Working folder** (an existing
     folder on this host, selectable with the folder browser). Leave the folder empty to create
     the default `Workspace` source inside the app data directory. Click **Create organization**.
   - **Join with invite** — enroll this machine as a worker on another relay. Enter the **Relay
     URL**, **Organization ID**, **Invite code** (case-insensitive, stored uppercase), and a
     **Name for this machine** (defaults to `worker`), then click **Join organization**. A worker
     lands on the worker page with the relay URL and an **Open desk on relay** link instead of a
     local desk.

The onboarding rail shows the remaining steps: **Organization**, **Provider**, **Models**,
**Agents**.

## Connect a model

Agents need at least one model from the organization's provider list before you can enter the
desk.

1. On **Connect a provider**, fill:
   - **Provider name** — label shown next to models.
   - **Driver** — choose from OpenAI, OpenAI compatible, Anthropic, OpenRouter, Google Gemini,
     Groq, Mistral, xAI, Together, Kimi, Z.ai, Ollama, Ollama Cloud, NVIDIA, Cerebras, MiniMax,
     Xiaomi MiMo, Qwen (Alibaba), Alibaba, or DeepSeek.
   - **API URL** — optional where the driver defines endpoints or a default URL; some drivers
     such as a custom OpenAI-compatible endpoint require a URL or a Workspace ID to complete a
     template.
   - **API key** — stored in the organization vault; leave empty for local runtimes that do not
     need one.
2. Click **Connect and discover**. The provider is created and the wizard moves to **Attach
   models**.
3. The Models step automatically runs discovery and lists **From provider** models. Click
   **Attach** beside a supported model, or type a **Model name** under the manual attach field and
   click **Attach**. The first attached chat model also becomes the organization's default model
   if none is set. **Discover** re-runs discovery; **Continue to desk** is enabled only when at
   least one model is attached. **Skip for now** moves on to the next step.
4. On **Add agents**, **Genie** is marked **Default** and always selected. Select any additional
   presets you want. Click **Create** to create the selected agents, or **Skip for now** to enter
   the desk without creating more. You can change or add agents later.

Alternative: open **Settings → Providers** directly to manage providers and models outside the
wizard. See [Models and providers](/models/providers/) and [Local models](/models/local/).

## Create an agent

During onboarding, **Genie** (chief-of-staff preset) is created if you click **Create**. Later:

1. Open **Settings → Members** (the People/Members directory shares one actor list for people and
   agents) and click **New agent**.
2. The **Presets** dialog opens on the agent kind. Pick a system preset (for example **Coder**) or
   click **New from scratch**. You can also **Import** preset archives.
3. In the **New agent** configuration dialog, review or edit the categories: **Identity**,
   **Capabilities**, **Access**, **Execution**, **Limits**, **Context**, **Memory**, **Graph**,
   **Subagents**, **Hooks**, and **Modes**. Save to create the agent.

The preset agent can be created during onboarding or later from Settings → Members. See
[Your first agent](/start/first-agent/) and [Agents](/agents/create/).

## Set up Harnesys for yourself

After entering the desk, ask Genie **"Set up Harnesys for me"** (or click the matching starter in the assistant panel). Genie loads the bundled `personal-setup` skill and runs a short interview: one question at a time, with pushback on vague goals and web verification of checkable claims (market, competitors, prices, regulation). The result is a small set of context documents in `context/` of the default workspace source: `README.md`, `constitution.md`, `goals.md` and `business.md` (or `project.md`), each with line budgets, `updatedAt`/`reviewBy` metadata and `user-stated` / `verified-online` / `unverified` evidence tags. Nothing is written until you confirm the outline; workspace files are visible to organization members, so do not store secrets there. Later, ask Genie to update the files instead of starting over, and expect a review reminder. You can also ask Genie to build a **Proactive pulse** dashboard from the starter template and a briefing automation once the context is saved.

## Start a thread

- From the home screen, click **New thread** under **Create**. The **New chat** dialog lists
  people and agents; pick one agent to open your latest chat or click **Start new chat** to create
  a fresh thread, or pick several actors to create a group thread.
- Or open **Threads** in the sidebar and create a thread for an agent.
- Type a task in the composer and send it. The run appears in the transcript; tool calls, steps,
  errors, and run state stream into the thread.
- Open the agent's panel to open an agent configuration dialog or inspect files, memory, and
  pending requests. Thread settings (gear menu) expose **Title**, **Members**, **Share with org**,
  **Context files**, history and responder settings, mute, diagnostics, archive, and delete.

The first time you land on the organization desk (with no deep-linked tab open), the **Quick
tour** card auto-starts once per organization after a short delay and walks through the
organization header, sidebar sections, workspace, assistant button, and settings. Deep links do
not interrupt. Replay it with the compass button or **Take the tour**; completion is stored per
organization in browser local storage.

## Approvals and the inbox

When an agent calls a tool that requires permission, requests more budget, asks a question,
proposes a memory or agent change, or needs file access, the run pauses and an approval appears:

- in **Inbox** in the sidebar, where you can review details and decide;
- inline in the thread as a confirmation or approval card.

Available approval options depend on the request: **approve**, **approve once**, **deny**,
**block path**, and **close**. Decisions can be scoped once, for the run, or always where the
approval supports it. See [Inbox](/desk/inbox/) and [Permissions and approvals](/tools/permissions/).

## Next steps

- Configure limits, access, tools, and graph in [Your first agent](/start/first-agent/).
- Add projects and repositories in [Projects](/workspace/projects/) and [Sources](/knowledge/sources/).
- Share the organization and invite a member in [Members](/security/members/).
- Create a recurring task in [Automations](/automation/schedules/).
- Connect more machines in [Hosts and fleet](/fleet/).
- Configure backups and updates for a server in [Backup and restore](/install/backup/) and
  [Updates](/install/updates/).
