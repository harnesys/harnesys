---
title: "Languages and LSP"
order: 4
description: "Bundled editor languages, the language server catalog, server role resolution, installation and restart behavior, linters, org LSP configuration, runtime limits, and troubleshooting."
---

## Bundled languages

Harnesys does not bundle language server executables. The editor bundles Monaco's syntax definitions and the language table documented in [Code editor](/workspace/editor/): Plain Text, TypeScript, JavaScript, JSON, Markdown, CSS, SCSS, Less, HTML, XML, Shell, Python, Rust, Go, Java, C, C++, SQL, YAML, TOML, Dockerfile, and INI. Monaco's built-in TypeScript/JavaScript worker provides baseline editing when no project server is attached, and Harnesys adds semantic highlighting for TypeScript/JavaScript plus import and HTML path links.

Language intelligence and linting come from servers referenced by the organization LSP configuration, from installed plugins that declare `lspServers`, or from entries added from the built-in catalog. Server executables resolve through the organization toolchain's effective `PATH` and per-command overrides (see [Toolchain](#toolchain-and-path-resolution) below).

## Language servers

Each server entry has a **role**:

- `intelligence` — owns extensions and provides diagnostics plus hover, definition, references, and completion to the editor and the agent `lsp` tool. For each extension, only the first `intelligence` server in resolution order owns it: per-source override servers (`sources.lsp_json`) and file-configured organization servers (`~/.harnesys/orgs/<orgId>/lsp.json`, with a source entry replacing the organization entry with the same id) claim their extensions first, then approved plugin servers claim the remaining extensions. A server that loses an extension is shadowed/omitted.
- `lint` — runs alongside the intelligence owner for every matching extension and contributes diagnostics only. Linter servers are never shadowed by extension ownership.

When no extension matches, server requests fail with `no lsp server for .<ext>` and the editor status menu shows `no LSP server for .<ext> — add one in Settings → LSP or install a plugin that declares lspServers`.

### Catalog

The catalog ships with the server and is shown in **Settings → Agent setup → LSP** under **Language servers** and **Linters**. `Add` writes the entry to the organization config; `Add & install` also runs the install plan when the command is not on `PATH`.

| Server id | Command | Role | Extensions | Install |
| --- | --- | --- | --- | --- |
| `typescript` | `typescript-language-server --stdio` | intelligence | `.ts .tsx .js .jsx` | npm: `typescript-language-server typescript` |
| `typescript-vtsls` | `vtsls --stdio` | intelligence | `.ts .tsx .js .jsx` | npm: `@vtsls/language-server typescript` |
| `typescript-tsgo` | `tsgo --lsp --stdio` | intelligence | `.ts .tsx .js .jsx` | npm: `@typescript/native-preview` |
| `typescript-deno` | `deno lsp` | intelligence | `.ts .tsx .js .jsx` | npm: `deno` |
| `python` | `pyright-langserver --stdio` | intelligence | `.py .pyi` | npm: `pyright` |
| `basedpyright` | `basedpyright-langserver --stdio` | intelligence | `.py .pyi` | manual: install `basedpyright` |
| `go` | `gopls` | intelligence | `.go` | shell: `go install golang.org/x/tools/gopls@latest` (needs `go`) |
| `rust` | `rust-analyzer` | intelligence | `.rs` | shell: `rustup component add rust-analyzer` (needs `rustup`) |
| `css` | `vscode-css-language-server --stdio` | intelligence | `.css` | npm: `vscode-langservers-extracted` |
| `html` | `vscode-html-language-server --stdio` | intelligence | `.html` | npm: `vscode-langservers-extracted` |
| `json` | `vscode-json-language-server --stdio` | intelligence | `.json` | npm: `vscode-langservers-extracted` |
| `bash` | `bash-language-server start` | intelligence | `.sh .bash` | npm: `bash-language-server` |
| `yaml` | `yaml-language-server --stdio` | intelligence | `.yaml .yml` | npm: `yaml-language-server` |
| `java` | `jdtls` | intelligence | `.java` | manual: JDK 21+ and Eclipse JDT LS |
| `clangd` | `clangd` | intelligence | `.c .h .cc .cpp .cxx .hpp .hh .hxx` | manual: LLVM `clangd` |
| `stylelint` | `stylelint-language-server --stdio` | lint | `.css .less .scss` | npm: `@stylelint/language-server stylelint` |
| `markuplint` | `markuplint-language-server --stdio` | lint | `.html` | npm: `@markuplint/language-server markuplint` |
| `ruff` | `ruff server` | lint | `.py .pyi` | manual: `uv tool install ruff` or `pipx install ruff` |
| `biome` | `biome lsp-proxy` | lint | `.ts .tsx .js .jsx .json .jsonc .css` | npm: `@biomejs/biome` |
| `eslint` | `vscode-eslint-language-server --stdio` | lint | `.ts .tsx .js .jsx .mjs .cjs` | npm: `vscode-langservers-extracted` |

### Installation, approval, and lifecycle

- **Install plan kinds**: `npm` runs `npm install -g <packages>` (or `bun add -g` when `npm` is not on the effective `PATH` and `bun` is); `shell` runs the listed command in `/bin/sh -lc` after checking the prerequisite (`go` or `rustup`) is on `PATH`; `manual` entries cannot be installed from the app and return HTTP 422 `LSP_MANUAL_INSTALL` with the hint. Installs time out after 300 seconds and errors include the last 8 lines of output. After a catalog install, the config entry is seeded if it was not already configured; if the command is still not on `PATH` the UI reports `installed <command> but it is not on PATH — check toolchain settings`.
- **Plugin servers** come from plugin `lspServers` manifests (inline object or `./....json` file) with ids `plugin:<plugin>:<serverId>`. They require approval of the raw server id on the plugin; until approved they show `needs approval` and do not start. **Approve** grants the server and restarts it. Plugin servers can be stopped/enabled per organization; `Delete` is only available for file-configured servers.
- **Stop / Enable**: stopping a file server writes `"disabled": true` into its config entry; enabling removes that flag. Plugin state is stored on the plugin registry. Both invalidate that server's running sessions and refresh open editor LSP bridges so stale diagnostics clear.
- **Restart**: invalidates all live sessions for the server (and clears its crash counters), cancels startups, and rebuilds the view; the next editor or agent request starts a new process. The editor dropdown's restart button restarts every enabled server matching the current file; for managed servers each row also has its own **Restart** and **Stop/Enable** action.
- **Delete**: removes a file-configured entry from the config and invalidates its sessions.
- **Server processes** start lazily on first use, speak LSP over stdio, and are pooled per organization with one slot keyed by `cwd`, `serverId`, and sorted allowed roots. `settings` and `initializationOptions` are passed during initialization. `env` entries are merged into the child environment after `PATH` is set from the toolchain. Plugin-only fields include `projectFolder` (root override relative to or absolute from the project root), `startupTimeoutMs`/`startupTimeout`, `shutdownTimeoutMs`/`shutdownTimeout`, `restartOnCrash`, `maxRestarts`, `diagnostics: false`, and `transport`. Only `stdio` transport is supported; `socket` fails at session start with `lsp transport "socket" is not supported`. File configs in `lsp.json` accept `command`, `args`, `role`, `extensionToLanguage`, `settings`, `initializationOptions`, and `env`.

## Linters and formatters

Linters are configured and executed exactly like language servers but with role `lint`: every enabled linter whose extensions match the file runs for diagnostics, in parallel with the intelligence owner, and its diagnostics are merged by server id. `stylelint`, `markuplint`, `eslint`, `biome`, and `ruff` are the catalog linters. Note that Harnesys currently sends only document sync, diagnostics, hover, definition, references, completion, and completion resolve requests; it does not send `textDocument/formatting`, `codeAction`, `rename`, or similar requests, and there is no formatter configuration UI. Biome and Ruff are therefore used here for diagnostics only, not formatting. The **Format Document** / **Format Selection** / **Rename Symbol** items in the editor context menu appear only for Monaco actions that are supported by the current language services.

## Org LSP settings

Open **Settings → Agent setup → LSP** (page header **Language servers & linters**). The page shows:

- validation diagnostics from the LSP config file, if any
- **Runtime limits** (below)
- **Configured** — servers loaded from `<harnesys home>/orgs/<orgId>/lsp.json` (default `~/.harnesys/orgs/<orgId>/lsp.json`; the UI labels this source `orgs/<orgId>/lsp.json`). Each row expands to **Details** (server id, role, command, extensions, source) and problem hints such as command not found, plugin approval required, disabled, or `lastError`. Actions are **Restart**, **Stop/Enable**, **Install** when applicable, and **Delete** for file servers.
- **Plugins** — approved/unapproved plugin-provided servers with **Approve**, **Restart**, **Stop/Enable**
- the **catalog** grouped into **Language servers** and **Linters**
- **Raw config** — a JSON textarea editing the same `lsp.json`; **Save** validates and writes it, **Discard** resets the draft. Invalid JSON, a non-object root, missing `command`, invalid `role`, or invalid `runtime` produce diagnostics and are rejected with `invalid LSP config: ...`.

The file accepts either `{ "servers": { ... }, "runtime": { ... } }` or a bare server map with an optional top-level `runtime` key. Example:

```json
{
  "servers": {
    "typescript": {
      "command": "typescript-language-server",
      "args": ["--stdio"],
      "role": "intelligence",
      "extensionToLanguage": {
        ".ts": "typescript",
        ".tsx": "typescriptreact"
      },
      "env": { "NODE_OPTIONS": "--max-old-space-size=4096" }
    },
    "ruff": {
      "command": "ruff",
      "args": ["server"],
      "role": "lint",
      "extensionToLanguage": { ".py": "python" }
    }
  },
  "runtime": { "idleTimeoutMinutes": 10, "maxSessions": 8 }
}
```

Extension keys are normalized to a leading dot; `role` defaults to the catalog role for that server id, otherwise `intelligence`. Saving raw config, upserting a server, or deleting a server invalidates affected sessions; runtime limits are read from `lsp.json` when sessions are acquired and during the idle sweep. In the source settings dialog, **LSP override** (`sources.lsp_json` in `org.db`) stores a per-source JSON override and validates it with the same parser (servers and optional `runtime`). The running LSP adapter merges the source override with the organization `lsp.json` and approved plugin servers: an entry with the same server id replaces the organization entry, other source entries are added for that source's editor and HTTP LSP queries, and an entry that claims an extension owns it before organization entries and plugins. Runtime limits remain organization-wide. The agent `lsp` tool uses the organization and plugin servers only.

## Runtime limits

Runtime limits are per organization, stored in the `runtime` object of `lsp.json`, and editable under **Runtime limits** on the LSP settings page.

| Setting | Default | Valid range | UI choices / behavior |
| --- | --- | --- | --- |
| Idle timeout | `10` minutes | 0–240 | 0 (Keep running), 5, 10, 15, 30, 60 minutes; idle sessions are swept every 30 seconds; `0` never times out idle servers |
| Max sessions | `8` | 1–32 | 1, 2, 4, 6, 8, 12, 16, 24, 32; when exceeded, the least-recently-used idle session is stopped; in-use sessions are not evicted |

Other fixed limits and timings:

| Concern | Value |
| --- | --- |
| Server request timeout | 20 seconds; shutdown 5 seconds |
| Editor query timeout | 10 seconds client-side, aborted on cancellation |
| Crash restarts | `restartOnCrash` defaults enabled; up to 3 restarts (`maxRestarts` default 3) per session key before `restart limit reached (3)`; a server that exits during startup fails that request |
| Document sync | Client debounce 250 ms, retry backoff up to 8 s; server keeps at most 256 synced documents and accepts up to 1,000 changes per sync; diagnostics refresh debounced 200 ms |
| Diagnostics push | SSE `/api/orgs/:orgId/lsp/events?sourceId=...&worktreeId=...` replays latest frames for that source/worktree root and sends keep-alives; client reconnects with exponential backoff capped at 30 s and resyncs the document after reconnect |
| Binary install | 300 seconds timeout |

The same servers also power the agent `lsp` tool (`diagnostics`, `definition`, `references`, `hover` with 0-based line/character; see [Packs](/tools/packs/)).

## Toolchain and PATH resolution

LSP binaries are resolved against the organization toolchain (see **Settings → Agent setup → Toolchain**). Pinned Node/Python/Rust/Go runtime bin directories are prepended to the effective `PATH`; `mode: auto` probes the configured shell's login `PATH` (8-second timeout), while `mode: custom` skips the probe and uses managed global bin directories plus **Extra PATH directories**. A per-command override (`commandOverrides`) wins over `PATH` lookup. Language servers inherit this effective `PATH`, and terminals get the same `PATH` plus `SHELL`. **Refresh** on the Toolchain page invalidates the toolchain cache and all LSP sessions.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Status says `LSP off`, message `no LSP server for .<ext>` | No file/plugin server claims the extension. Add one from the catalog or enable the relevant plugin server in Settings → Agent setup → LSP. |
| Config server shows `needs approval` | A plugin declared the server and its raw id has not been approved. Press **Approve**, then **Restart**. |
| Config server shows `disabled` | The server was stopped (`disabled: true` in `lsp.json` or plugin state). Press the enable/play button. |
| `not installed` or `command not found: <cmd>` | The command is missing from the toolchain `PATH`. Use **Install** for installable catalog entries, install manual tools yourself, or use Toolchain → Dependencies to add an override or extra PATH directory; then **Refresh** and **Restart**. |
| `installed <cmd> but it is not on PATH` | Install succeeded but the effective `PATH` cannot see it. Check Toolchain settings and pin/install the runtime or add the bin directory. |
| `Server failed to start` / `LSP error` | Hover the row or open the editor LSP menu for `lastError`/stderr details. Frequent causes: missing runtime, bad `command`/`args`, `transport: "socket"`, server crash during initialize, or crash limit reached. Fix config and press **Restart**. |
| `LSP install failed` | Installer output tail explains the failure. Shell installs require `go` or `rustup` on `PATH`; manual entries show an install hint instead of running. |
| Diagnostics stop appearing after editing | The document sync retries snapshots when versions mismatch; check the SSE connection and press **Restart** in the LSP menu. For TypeScript/JavaScript, an active intelligence server suspends the built-in Monaco service, so diagnostics come from that server. |
| `invalid LSP config` on save | The raw JSON has invalid syntax or an invalid server/runtime entry; the validation banner lists each problem. |
| Servers fail after moving/renaming a project | Session keys include `cwd`; sessions restart on next request. If the binary was installed under a directory outside `PATH`, pin the runtime or add the directory in Toolchain settings. |
| A per-source override does not apply to agent `lsp` tool calls | Source overrides apply to source editor and HTTP LSP queries; move the entries to the organization LSP config for the agent tool. |
