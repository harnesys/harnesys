<p align="center">
  <img src="landing/assets/social-banner.png" alt="Harnesys — a control plane for your AI agent team" width="100%">
</p>

<h1 align="center">Harnesys</h1>

<p align="center">
  <a href="https://github.com/harnesys/harnesys/actions/workflows/ci.yml"><img src="https://github.com/harnesys/harnesys/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/harnesys/harnesys/releases"><img src="https://img.shields.io/badge/release-v0.7.0-2f7f6f" alt="Release"></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey" alt="Platforms">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-FSL--1.1--ALv2-blue" alt="License"></a>
</p>

<p align="center">
  <a href="https://harnesys.github.io/harnesys/">Landing</a> ·
  <a href="https://github.com/harnesys/harnesys/releases">Download</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#development">Development</a> ·
  <a href="LICENSE">License</a>
</p>

---

Harnesys is a self-hosted control plane for teams of AI agents. One host runs the API and the desk UI, worker machines pair into a fleet, and agents get threads, tools, skills, knowledge, schedules, and approvals — with every run visible and every sensitive step waiting for your decision.

Agents do the work. You keep the controls.

- **Audit everything** — every tool call with input and exit code in the transcript, per-turn token counts, question cards when an agent needs your call.
- **Shape every agent** — a visual graph editor (ReAct by default), spawn/handoff between agents, thirteen config categories, budgets on steps and tokens.
- **Automate the routine** — cron schedules, webhook triggers, label rules that route board issues to the right agent.
- **Stay in control** — permission gates (`allow / ask / deny`) on file writes, shell, network, MCP, and agents; org vault, audit log, file-access rules.
- **Keep your data** — per-org SQLite under your home directory, ~20 model providers or a local Ollama, no cloud account.

## Install

### Desktop app (recommended)

Downloads from [GitHub Releases](https://github.com/harnesys/harnesys/releases) — the host ships as a sidecar inside the app:

| Platform | Files |
|---|---|
| macOS (Apple silicon / Intel) | `Harnesys_aarch64.dmg` · `Harnesys_x64.dmg` |
| Windows (x64 / ARM64) | `Harnesys_x64-setup.exe` · `Harnesys_arm64-setup.exe` |
| Linux (x64) | `Harnesys_amd64.AppImage` · `Harnesys_amd64.deb` |

First launch on macOS: right-click the app and choose **Open** — the build is not notarized. The app auto-updates via signed releases.

### Docker (server + web UI)

```bash
docker compose -f deploy/docker-compose.yml up -d
```

Host and web UI in two containers over one volume; an optional SearXNG profile keeps `web_search` on your own infrastructure. Updates: `docker compose -f deploy/docker-compose.yml pull && docker compose -f deploy/docker-compose.yml up -d` — the desk shows a toast and a Settings → Updates entry when a newer release exists. Served over HTTPS, the same UI installs on phones and tablets as an app — see [`apps/docs/content/install/pwa.md`](apps/docs/content/install/pwa.md).

### Server binaries and CLI

`harnesys-host`, `harnesys-web`, and the `harnesys` CLI for Linux and macOS (x64, arm64) plus `client-dist.tar.gz` are on the [Releases page](https://github.com/harnesys/harnesys/releases). Pair worker machines with the CLI:

```bash
harnesys login <relayUrl>
harnesys owner init
harnesys host invite --org <orgId> --name <nodeName>
harnesys host enroll <relayUrl> <code> --org <orgId> --name <nodeName>
harnesys host doctor          # diagnostics
harnesys host promote ...     # live relay-role transfer
harnesys update               # self-update host/web binaries from the latest release
```

## Quick start

1. **Install** the desktop app (or start `docker compose`).
2. **Open the desk** — the app starts a local host on `127.0.0.1:47474` and opens the UI. Data stays in `~/.harnesys`.
3. **Add a model** — pick a provider from the catalog (OpenAI, Anthropic, Google, OpenRouter, Groq, local Ollama, …) or point at any OpenAI-compatible endpoint.
4. **Give an agent a task** — pick a preset or draw a graph, write the task in chat, approve the steps you care about.
5. **Reach more machines** — add SSH hosts in Hosts for terminals, live file editing and a doctor, promote a host to a fleet node from the wizard, or pair workers with the CLI; cron schedules and label rules keep the inbox fed.

## What you get

| | |
|---|---|
| **Runs you can audit** | Full transcript per run, question cards with fixed options, stop/restart at any point. |
| **Agents you can shape** | Presets for agents and whole teams, graph editor with spawn/handoff/map/wait nodes, thirteen config categories. |
| **A workspace built in** | Files, Monaco editor with LSP, git panel, real PTY terminals — next to the chat, for when the work is code. |
| **Hosts you can reach** | Register SSH hosts with a Vault password or key, open terminals, edit remote files through live SFTP, attach SSH sources, run a doctor, and promote a host to a fleet node from a wizard. |
| **Work while you sleep** | Cron schedules bind an agent + thread + permission mode; webhooks wake threads; label rules dispatch issues. |
| **Memory that persists** | Pins, promoted facts, episodic logs, knowledge roots with hybrid full-text + vector search (RAG). |
| **Extend everything** | Skills agents can author themselves, plugins from git/npm, `mcp.json` per org or project, hooks on 19 lifecycle events. |

<p align="center">
  <img src="landing/assets/approval-thread.png" alt="A Support Agent run parked on an approval card, asking the owner for a decision" width="49%">
  <img src="landing/assets/board-flow.png" alt="Issue board automation flow with label dispatch rules" width="49%">
</p>
<p align="center">
  <img src="landing/assets/workflow-editor.png" alt="Visual agent graph editor" width="70%">
</p>

## How it fits together

- Your main machine (or a VPS) runs the **relay** — the host API, SQLite, the desk.
- Worker machines **enroll** with an invite code and run agents on their own files.
- The desk opens in the desktop app or any **browser** pointed at the relay.
- Decisions come back to you as approval cards; the journal, gates, and inbox are fleet-wide.

## Documentation

| Path | Contents |
|---|---|
| [`apps/docs`](apps/docs) | User documentation site (markdown in `apps/docs/content`) |
| [`apps/server`](apps/server) | Host API: architecture, endpoints, configuration |
| [`apps/webui`](apps/webui) | Desk SPA: layout, realtime, theming |
| [`apps/cli`](apps/cli) | CLI: commands, session files |
| [`apps/desktop`](apps/desktop) | Tauri shell: sidecar, updater, builds |
| [`apps/docs/content/install/pwa.md`](apps/docs/content/install/pwa.md) | Installable web app: manifest, service worker, HTTPS and proxy rules |
| [`deploy/`](deploy) | Docker compose, Dockerfiles, SearXNG |
| [`apps/docs/content/integrations/addons/authoring.md`](apps/docs/content/integrations/addons/authoring.md) | Build and install an add-on without the monorepo |

## Development

Requirements: [Bun](https://bun.sh) 1.5+, Rust (desktop builds only).

```bash
bun install
bun run dev        # dev stand: host API on :47473 (home ~/.harnesys-dev) + web UI on :5173; override DEV_SERVER_PORT / DEV_UI_PORT / DEV_HARNEYSYS_HOME in the root .env

bun run lint       # biome check .
bun run test       # bun test (1500+ unit tests)
bun run typecheck  # tsc --noEmit across workspaces
bun run gates      # all pre-release gates; skips blocks whose inputs did not change since last pass
bun run gates --force  # rerun every selected gate (see scripts/gates/README.md)
bun run gates --affected  # only gates and specs in the uncommitted-change impact radius

bun run build:host     # build/harnesys-host + build/assets (includes bundled ripgrep)
bun run build:web      # build/harnesys-web
bun run build:cli      # build/harnesys
bun run build:desktop  # Tauri bundles (dmg/nsis/appimage/deb)

bun run release <semver>  # bump versions, tag, push
```

The same dev stand runs in a container against the production toolchain
(Debian/glibc, chromium libs, git/node) with isolated state — see
[`deploy/dev/README.md`](deploy/dev/README.md):

```bash
docker compose -f deploy/dev/docker-compose.yml up -d --build   # UI :5173, API :47473
```

Monorepo layout (Bun workspaces):

| Path | What it is |
|---|---|
| `apps/server` | Hono + Brix (DI) + Drizzle/SQLite + Zod; 77 REST controller groups, SSE/WS realtime |
| `apps/webui` | Vite 8, React 19 + React Compiler, Tailwind 4, TanStack Query, Monaco, xterm |
| `apps/cli` | Single-binary CLI via `bun build --compile` |
| `apps/desktop` | Tauri v2 shell, host sidecar, signed auto-updater |
| `packages/brix` | Nest-style DI/module framework on top of Hono |
| `packages/contracts` | Zod REST contracts shared by server and clients |
| `packages/harnesys` | Agent engine: run engine, tool packs, graphs, memory |
| `packages/studio-shared` | Shared types and pure helpers |

Architecture: clean architecture in a Nest-style layout — controllers are thin facades over use-cases, ports are abstract classes in `domain`, adapters implement them, modules wire everything via DI at boot. Errors follow one contract `{statusCode, errorCode, message, path, timestamp, traceId?}`; logs go through Pino. Realtime is push-only: SSE for runs and watches, WebSockets for fleet workers and terminals — no polling anywhere.

## License

[Functional Source License 1.1, ALv2 Future License](LICENSE) (`FSL-1.1-ALv2`) — source available.

- Use, read, modify, and redistribute Harnesys for any purpose **except competing use**. A competing use is offering Harnesys, or a product or service with substantially similar functionality, to others as a commercial product or service.
- Each version of the software converts to the **Apache License 2.0** on its second anniversary.
- Internal use, non-commercial education and research, and professional services around the software are all permitted purposes.
- Commercial use that would otherwise be a competing use is available under a separate commercial license — contact [mikestotik@gmail.com](mailto:mikestotik@gmail.com).
- **Harnesys** is a trademark. The license grants no right to use the name or logo, and rebranded forks are not permitted.

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; by opening a pull request you agree to the [CLA](CLA.md).
