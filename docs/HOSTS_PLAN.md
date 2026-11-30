# Hosts: SSH connections, remote terminals, remote sources, fleet-node provisioning

Status: plan, not started. Owner of the design: architect. Executors: follow phases in order of the dependency table (§8).
Read `AGENTS.md` first. Everything here is additive to the core except the Fleet settings page, which is replaced.

## 1. Goal and requirements (from the user)

1. Settings gets one page, **Hosts**. It replaces the **Fleet** page. It holds every machine the org can reach: this machine, SSH connections, enrolled fleet workers.
2. A host is added as an SSH connection (Termius/Dokploy style): host, port, user, password / private key (from the **Vault**, from a file, or ssh-agent). SSH keys live in the Vault and are attached to a connection.
3. The sidebar **Terminals** `+` menu offers a terminal on every host, next to the local sources.
4. **Sources** can be attached from a remote host (must-have): browse remote folders, edit files, open terminals in them.
5. A host card has **Make fleet node**: doctor, installing missing dependencies, installing `harnesys-host`, running it as a service, pairing it as a fleet worker (Dokploy "Setup Server" flow).
6. No parallel mechanisms. After this work everything else is additive (Docker transport, tmux sessions, remote git, remote LSP, ...).

## 2. Facts that shape the design (verified in code, 2026-11-30)

| Fact | Where |
| --- | --- |
| SSH exists only as system `ssh` binary, ControlMaster per `user@host:port`, `BatchMode=yes`, `StrictHostKeyChecking=accept-new`. No identity file, no password, no passphrase handling. | `packages/harnesys/src/application/process-jobs/ssh-process-backend.ts`, `ssh-argv.ts` |
| `ProcessSpawnBackend.start` is **synchronous**; pty needs a `Bun.Subprocess` with `.terminal`. Secrets are async (`SecretStorePort`). So credentials must be handled **before** `jobs.start`. | `process-job-backend.ts`, `process-job-registry.ts` |
| SSH runtime dir is hardcoded `$HOME/.harnesys/run/ssh` (ignores `DEV_HARNEYSYS_HOME`) in two places. | `ssh-process-backend.ts:24`, `terminal-sessions.adapter.ts:77` |
| User terminals are created only from a source (`POST orgs/:orgId/sources/:sourceId/terminals`), always local, no `target`. Sidebar menu lists sources only. Tab needs `projectId`; `projectId \|\| routeOrgId` is an existing pattern (agent sessions). | `create-terminal-session.use-case.ts`, `terminal-sessions.adapter.ts`, `terminal-section.tsx` |
| Agents can already use `target:{kind:'ssh',host}` with ad-hoc hosts, gated by `ssh-host` permission rules. | `packs/shell/terminal-targets.ts`, `ssh-host-gate.ts` |
| Fleet node id == machine id (`MachineConfigPort.get().id`) == `hostId` in sources. Node row lives in org db `nodes`. Worker dials the relay (HTTP heartbeat + WS). No inbound port on the worker. | `domain/machine/machine-config.port.ts`, `infra/fleet-hub/worker-dialer.*`, `org-sql.ts` |
| Pairing = `POST /api/discovery/pair` on the worker (`@Public`), enroll = `POST /api/fleet/enroll` on the relay. Worker applies it on the next dialer tick (<=30s). | `discovery.controller.ts`, `pair-with-relay.use-case.ts`, `enroll-on-relay.use-case.ts` |
| Fleet content proxy exists for files only. Git, terminals, LSP, knowledge are local-only even for fleet nodes. | `routing-content.adapter.ts`, `worker-content.handler.ts`, `git-worktree-resolver.ts` |
| Content engine is **sync `node:fs`** over a local root (`fs-content-ops.ts`, `fs-tree-walk.ts`, `fs-search-walk.ts`, `fs-content-search.ts`, `fs-content-replace.ts`, `fs-copy-ops.ts`, `path-jail.ts`); the fleet worker handler reuses the same functions. | `apps/server/src/app/infra/content/` |
| `SourceDistribution` is `host-bound \| addon-cloud`. `parseDistribution` silently turns an unparsable value into a fake host-bound with a zero UUID. `boundHostId()` returns null for any non-host-bound kind. Cloud sources mirror into a local dir (precedent for "files live elsewhere"). | `contracts/src/source.ts`, `source-registry.adapter.ts:313`, `ui-visibility.policy.ts` |
| Vault: AES-256-GCM per-org secrets, names `^[A-Za-z][A-Za-z0-9_-]{0,63}$`, refs `secret:NAME`, 64 KB value limit. Browser credentials are the precedent for "metadata in sqlite, secret in the store". | `domain/secret/vault-keys.ts`, `put-browser-credential.use-case.ts` |
| No drizzle migrations: hand-written DDL in `org-sql.ts`, wired in `org-sql-ensure.ts`, columns added by `migrateXColumn`. | `infra/org-sqlite/` |
| Live updates: domain `*-events.port.ts` -> in-memory adapter -> `events-watch-bridge.ts` -> SSE frame in `studio-shared/events-watch.ts` -> `shared/api/events.ts` `watchX`. UI never polls. | `infra/events-watch/` |
| No ssh library in any `package.json`. Host binary is `bun build --compile`, cross-compiled for 4 targets. Release publishes no checksums. | root `package.json`, `.github/workflows/release.yml` |
| Spikes run on this machine (OpenSSH 9.9, local sshd on 127.0.0.1): ed25519 key auth; `ssh -s sftp` + a ~40-line SFTP v3 client lists/reads files; `ssh-add -` accepts a key on stdin; `ssh-keyscan` + `StrictHostKeyChecking=yes` with a private known_hosts works; `-R 127.0.0.1:PORT:127.0.0.1:RELAY` lets the remote reach the relay. Unix socket paths over ~100 chars fail. | spike notes |

## 3. Architecture

### 3.1 Concepts and owners (one concept, one owner)

| Concept | Owner | Notes |
| --- | --- | --- |
| **Host connection** (how to reach a machine: transport + auth + trusted host keys + facts) | new table `host_connections` + `HostConnectionRepositoryPort` | Transport is a discriminated union. Only `ssh` now. `docker` is a later additive member. |
| **Credentials** | the existing **Vault** (`SecretStorePort`, `secret:NAME` refs) | Connection stores **refs only**. SSH keys are Vault secrets. A generated key is secret `NAME` + variable `NAME_pub`. No new secret store. |
| **Fleet node** (identity, presence, runs, sync) | existing `nodes` + fleet ports | Untouched. A connection links to a node by `node_id`. |
| **Host view** (what the UI shows) | `ListHostsUseCase` read model | Composes local machine + connections + nodes + live status. No storage of its own. |
| **SSH connectivity** (master process, credentials delivery, host-key trust, tunnels) | `SshMasterPort` (+ `HostKeyTrustPort`) | The only code that spawns `ssh` masters. Engine `ssh` backend only **uses** an existing master socket. |
| **Remote command execution** (doctor, installer, search, future git) | `HostExecPort` | One-shot commands through the master. |
| **Remote files** | `SftpPort` + `ContentFs` implementation `SftpContentFs` | SFTP v3 client over `ssh -s sftp` through the master. |
| **Content engine** (tree/read/write/search/replace/copy/etag/jail) | one engine over a `ContentFs` interface, with `LocalContentFs` and `SftpContentFs` | Replaces the sync `fs-*` functions. Fleet worker handler uses the same engine with `LocalContentFs`. |
| **What a source can do** | `sourceCapabilities()` in `domain/source/source-capabilities.ts`, exposed as `Source.capabilities` | Server gates and UI read it. UI never branches on distribution kind. |
| **Terminals** | existing `TerminalSessionsPort`, extended with `target` | Local and ssh sessions share the registry, ws, sidebar. |
| **Provisioning** | `host_jobs` table + `ProvisionFleetNodeUseCase` + the existing `install.sh` (parametrized) | The installer script is the only owner of "how binaries are installed". |

### 3.2 Layering

```
contracts/hosts.ts, source.ts ──┐
domain/host/*  (ports, pure logic: error classifier, doctor parser, plan builder)
application/hosts/*  (use cases; ports only)
infra/hosts/ssh/*    (master, credentials, host-key, exec, tunnel, ssh_config parser)
infra/hosts/sftp/*   (SFTP v3 client, SftpPort adapter)
infra/hosts/*        (repository, job store, events, module)
infra/content/*      (ContentFs, engine, Local/Sftp fs, routing)
api/rest/hosts.controller.ts (+ hosts.schema.ts)
```

All modules are `global: true` infra modules (precedent `AppsModule`); application modules import no infra. Tokens are value imports (never `import type`).

### 3.3 Decision log (alternatives, mechanism, why they lost)

1. **Where SSH lives.** (a) `ssh2` npm lib in-process; (b) system `ssh` + ControlMaster (chosen).
   (a) gives password/key auth natively but adds a dependency into a 4-target `bun build --compile` and re-implements `~/.ssh/config`, ProxyJump, agent, known_hosts. (b) reuses the existing backend, gives ProxyJump/agent/config for free, one multiplexed connection per host for pty + exec + sftp + tunnel. Delta: needs OpenSSH client on the relay (macOS/Linux; Windows relay not supported, doctor says so).
2. **Credentials delivery with system ssh.** (a) `sshpass`; (b) in-memory agent; (c) short-lived temp files (chosen). Key: write to `<run>/ssh/tmp/<rand>` mode 0600 in a 0700 dir, `ssh-keygen -p -P <pass> -N ''` on the copy when a passphrase exists, `ssh -i file -o IdentitiesOnly=yes`, delete in `finally` right after the master is established (the master keeps the session). Password: `SSH_ASKPASS` + `SSH_ASKPASS_REQUIRE=force` + `BatchMode=no`, askpass script reads the password from a 0600 temp file path passed in env. Delta: a secret is on disk for ~1-5 seconds.
3. **Remote files.** (a) mirror to a local dir like cloud sources; (b) live SFTP (chosen); (c) install a worker first. Mirror keeps every local consumer working but needs hydrate/sync/conflicts and large repos are slow. Live SFTP is instant to attach and always fresh. Delta: local-fs consumers (git, LSP, knowledge, agent runs, fs watcher) are not available on SSH sources; they are gated by `sourceCapabilities()` with actionable messages, and **Make fleet node** is the upgrade path (sources migrate to `host-bound` on the node via the existing `SOURCE_ATTACH`).
4. **Content engine.** (a) third parallel `SshContentAdapter` re-implementing every op; (b) abstract the engine over `ContentFs` (chosen). (a) duplicates etag/jail/limits/search semantics forever. (b) is a one-time mechanical refactor of ~1100 lines; Local behavior is frozen by a golden test (§9).
5. **Host identity in the UI.** (a) merge connections into `nodes`; (b) separate `host_connections` linked by `node_id` + read model (chosen). `nodes.id` is the machine id and `role` is a closed union used in a dozen places; a non-fleet SSH host has no machine id. Delta: two ids (connection id, node id); the read model hides it.
6. **Reaching the relay from a provisioned worker.** Direct when the relay URL is reachable from the target; otherwise a relay-initiated `ssh -R` tunnel (default for a desktop relay behind NAT). Chosen by the doctor, overridable in the wizard.
7. **Host key trust.** Explicit Trust-on-first-use with a visible fingerprint, stored in the DB (source of truth), materialized to a per-connection `known_hosts` file, `StrictHostKeyChecking=yes`. A changed key is a hard error with an explicit re-trust action. The legacy ad-hoc agent targets keep `accept-new`.
8. **Permissions.** Reuse existing capabilities: `fleet.read` (list), `fleet.manage` (create/edit/delete/doctor/provision), `terminal.open` (terminals), `source.read/write` (files). No new capability (see §10, item 1).

### 3.4 Data model

`packages/contracts/src/hosts.ts` (Zod, exported from the contracts index):

```
VaultRef                = /^secret:[A-Za-z][A-Za-z0-9_-]{0,63}$/
SshAuth                 = { method:'agent' }
                        | { method:'password', passwordRef: VaultRef }
                        | { method:'key', keyRef: VaultRef, passphraseRef?: VaultRef }
                        | { method:'key-file', path: string, passphraseRef?: VaultRef }
SshTransport            = { kind:'ssh', host, port(1..65535, default 22), username, auth: SshAuth,
                            proxyJump?: string, keepAliveSec(default 15) }
HostTransport           = discriminatedUnion('kind', [SshTransport])
HostKeyEntry            = { algorithm, fingerprint: 'SHA256:...', publicKey: 'type base64' }
HostFacts               = { os, arch, distro?, home, shell, kernel?, collectedAt }
HostFleetConfig         = { connectivity:'direct'|'tunnel', tunnelPort?, serviceManager:
                            'systemd-system'|'systemd-user'|'launchd'|'manual',
                            installPrefix, installedVersion, downloadMode:'remote'|'upload' }
SshErrorCode            = AUTH_FAILED | HOST_KEY_UNTRUSTED | HOST_KEY_CHANGED | UNREACHABLE | TIMEOUT
                        | KEY_INVALID | PASSPHRASE_WRONG | SECRET_MISSING | SFTP_UNAVAILABLE
                        | SSH_BINARY_MISSING | TUNNEL_PORT_BUSY | UNKNOWN
HostConnectionStatus    = { state:'idle'|'connecting'|'connected'|'error', code?, message?, checkedAt? }
HostConnection          = { id, name, description, transport, hostKeys: HostKeyEntry[], nodeId: string|null,
                            fleet: HostFleetConfig|null, facts: HostFacts|null, status, createdAt, updatedAt }
HostView                = { id, kind:'local'|'ssh'|'fleet-node', name, description,
                            connection?: { id, summary:{host,port,username,authMethod}, status, facts },
                            node?: { id, role, status, sync, activeRuns, diskFreeBytes, dockerAvailable, lastSeenAt },
                            fleet: 'none'|'provisioning'|'linked'|'incompatible',
                            tunnel?: { state, remotePort },
                            capabilities: { terminal, files, agentRuns },
                            sourceCount, jobId?: string }
DoctorCheck             = { id, label, status:'ok'|'warn'|'fail'|'info', detail, fix?: 'install-deps'|... }
HostDoctorReport        = { collectedAt, checks: DoctorCheck[], facts: HostFacts }
HostJob                 = { id, hostId, kind:'provision'|'update'|'uninstall', state:'running'|'succeeded'|'failed',
                            steps: {id,label,state:'pending'|'running'|'done'|'failed'|'skipped',detail?}[],
                            logTail: string, seq, error?, startedAt, finishedAt? }
SourceDistribution      += { kind:'ssh', connectionId: uuid, remotePath: string(absolute, posix) }
SourceCapabilities      = { files, watch, git, lsp, knowledge, agentRuns, terminal }  (booleans)
```

Org db DDL (hand-written, `CREATE TABLE IF NOT EXISTS`, wired in `org-sql-ensure.ts`):

```
host_connections(id PK, org_id, name, description, transport, config_json, host_keys_json,
                 node_id, fleet_json, facts_json, status_json, created_at, updated_at,
                 UNIQUE(org_id, name))
host_jobs(id PK, org_id, host_id, kind, state, steps_json, log_text, seq, error, started_at, finished_at)
```

`config_json` is the Zod-validated transport. No secret value ever enters these tables.

### 3.5 Source capabilities (the seam that stops 30 `if (kind === ...)`)

`sourceCapabilities(source)` returns per kind:

| kind | files | watch | git | lsp | knowledge | agentRuns | terminal |
| --- | --- | --- | --- | --- | --- | --- | --- |
| host-bound (local host) | y | y | y | y | y | y | y |
| host-bound (remote node) | y | n | n | n | n | y | n |
| addon-cloud | y | y | y\* | y | y | y | y |
| ssh | y | n | n | n | n | n | y |

\* keep whatever it does today. `host-bound` remote values reflect today's behavior, not new promises. Every server entry point that needs a local path checks the matching capability first and throws a typed `SourceCapabilityUnavailableException(sourceId, capability, remedy)` (HTTP 409 + `errorCode`). `SourceLocationAdapter.resolve` throws the same exception for `ssh` sources instead of the generic "materialization absent". Message remedies: `ssh` + git/lsp/knowledge/agentRuns -> "This source lives on SSH host <name>. Make the host a fleet node to enable it."

## 4. Security model

- Vault refs only in the DB. Temp credential files: dir `<run>/ssh/tmp` mode 0700, files 0600, random names, removed in `finally`, never logged. Stderr is sanitized before it reaches logs or API (`sanitizeSshText`: strip key paths, askpass paths, secrets).
- Input validation (Zod + one shared function `assertSafeSshDestination`): `host` is a hostname or IP (`^[A-Za-z0-9]([A-Za-z0-9._:-]*[A-Za-z0-9])?$`, no leading `-`), `username` `^[A-Za-z_][A-Za-z0-9._-]*$` (<=64), port int, `proxyJump` comma list of the same grammar. This blocks option injection (`-oProxyCommand=...`). Remote paths are always single-quoted with `escapeShSingleQuoted` (already in `ssh-argv.ts`) or sent through SFTP; never interpolated raw.
- Host key: stored in DB, strict checking, changed key = hard error + explicit "I verified the new fingerprint" re-trust.
- Management endpoints require `fleet.manage` and an org whose role on this machine is `relay` (same `NotRelayOrgException` pattern as fleet). Terminals/files require the existing capabilities.
- Audit (`OrgAudit.append`): `host.created/updated/deleted`, `host.key-trusted/key-changed`, `host.terminal-opened`, `host.provision.started/succeeded/failed`, `host.update`, `host.uninstall`. Never secret values.
- Secrets never go to workers: SSH runs on the relay only. The one-time invite code reaches the target through ssh **stdin**, not argv.
- Reverse tunnel binds `127.0.0.1` on the target; enroll still needs the one-time code and a token afterwards. Documented in the wizard.

## 5. UX specification (all UI strings in English)

### 5.1 Settings -> Hosts (replaces Fleet)

Nav: group **Infrastructure**, first item **Hosts** (`ServerIcon`), description "Machines this organization can reach: SSH connections and fleet workers." `fleet` category is deleted everywhere (§7 P3).

Page, top to bottom:
1. **Summary strip** (ported from `fleet-page-header`): relay URL, live indicator, `N online / M offline`.
2. **This machine** card: name, role (Relay / Worker), version, address. Actions: "Invite a worker" (opens the invite dialog, ported from `fleet-invites-section`), under **Advanced**: Promote relay (ported `fleet-promote-panel`). On a worker-role org the card shows the relay and "Leave organization" and nothing else is editable.
3. **Host grid** (cards, Dokploy-style):
   - Header: server icon, name, status dot(s). Badges: `SSH`, `Fleet node`, `Tunnel`, `Update available`.
   - Body: `user@host:port`, OS/arch (from facts), "Sources: 2", last check time, fleet line (`Online · 2 active runs` / `Offline` / `Incompatible version`).
   - Primary row: **Terminal**, **Files** (opens Add source preselected to this host), **Setup** (doctor sheet), **Edit**, `...` menu.
   - `...` menu: Check connection · Make fleet node (when not linked) · Update worker · Restart service · Open service logs (opens a terminal tab running `journalctl -fu harnesys-host`) · Disconnect / Rotate token (existing fleet actions) · Remove host.
   - Remove dialog (when a node is linked): radio "Remove only the SSH connection" / "Also uninstall the worker and remove the fleet node".
   - Fleet nodes that were enrolled by invite and have no connection appear as cards with fleet actions and **Attach SSH connection**.
4. **Add host** split button: "SSH connection" (primary), "Invite a worker (it connects to us)". `Docker` slot is reserved, not shown.

Status semantics: SSH state `idle` is normal (masters connect on demand) and renders as a neutral dot "Not connected"; `connected` green; `error` red with the classified message and the fix action (Trust key / Edit credentials / Open Vault). One automatic "check all" runs once per page mount (concurrency 4, 6 s timeout, skipped for hosts checked < 60 s ago); results arrive through `hosts-changed`. There is no polling.

### 5.2 Add / edit SSH connection (dialog, modeled on the user's screenshot)

Fields: Name (defaults to host), Description (optional), Host, Port (22), Username, **Authentication** tabs:
- **Agent / default**: "Use ssh-agent and ~/.ssh/config of this machine."
- **Password**: Secret picker (see below).
- **Private key**: segmented `Vault` / `File on this machine` / `Generate`. Vault: secret picker + optional passphrase picker. File: path input with the file icon (reads nothing, just stores the path) + optional passphrase picker. Generate: name -> creates `secret:NAME` and variable `NAME_pub`, shows the public key with Copy and the one-liner `echo "..." >> ~/.ssh/authorized_keys` (Dokploy "manual process").
- Top-right dropdown **Import from ~/.ssh/config**: prefills host/port/user/key-file/proxyJump.
- Advanced: Keep-alive seconds, Proxy jump.
- **Secret picker** (shared component `SecretRefField`): combobox of existing Vault secrets + "Create new secret..." inline (name + value) that calls the Vault API and returns `secret:NAME`. Deleting a host never deletes Vault entries.
- Footer: Cancel / **Add and connect**. Submit = save draft in memory -> scan host key -> show **Trust host key** step (fingerprint SHA256, algorithm, "Compare with your provider console") -> connect test -> on success persist connection + facts and close; on failure stay on the form with the classified error and the specific fix.

### 5.3 Host sheet (click a card): tabs Overview · Doctor · Fleet · Sources

- **Overview**: facts, connection status, trusted fingerprints, edit/trust actions.
- **Doctor**: Dokploy "Validate" list: each check a row with value and ok/warn/fail icon, **Refresh**. Checks: SSH reachable, OS/arch supported, privilege (root / passwordless sudo / neither), curl or wget, tar, git, docker (optional), systemd/launchd, free disk, harnesys installed + version, version match with relay, SFTP subsystem, relay reachable from target, release asset available for this version.
- **Fleet**: state machine card. Not linked -> "Make fleet node" opens the wizard. Linked -> status, version, connectivity mode, **Update**, **Restart**, **Logs**, **Uninstall**.
- **Sources**: sources attached from this host, button "Add source from this host".

### 5.4 Make-fleet-node wizard

1. **Preflight**: runs the doctor; failures block, warnings explain. "Install missing dependencies" shows exactly which packages via which package manager and requires root or passwordless sudo (banner copied from Dokploy: "Connect as root or as a non-root user with passwordless sudo").
2. **Connectivity**: auto-selected result of "relay reachable from target": `Direct` (target reaches the relay URL) or `Reverse tunnel` (relay opens `ssh -R`; explains the relay must stay online). Advanced: relay URL override, remote tunnel port (auto-picked free).
3. **Download method**: `Download on the remote server` (default) / `Download here, then upload` (needed when the server has no internet).
4. **Review plan**: ordered action list + "View script" (read-only) per step.
5. **Run**: live step list (connect, preflight, deps, install, configure, service, tunnel, pair, await-node, link, migrate-sources) with a log pane; state is persisted in `host_jobs`, so closing the dialog or reloading resumes; failed step offers **Retry** (steps are idempotent) and **Uninstall**.
6. **Done**: node online; if SSH sources exist on this host -> "Move N sources to the fleet node" (default on).

### 5.5 Terminals

Sidebar `+` menu: group **Sources** (as today; SSH sources show a small server badge and are included), separator, group **Hosts** (every connection; status dot; click creates a terminal at the remote home). Terminal rows and the status bar show a target badge (`ssh · prod-vps`). Empty-state text becomes "Open a shell in one of your sources or hosts." Connection errors surface as a toast with the classified message and an "Open Hosts" action.

### 5.6 Sources

Add-source dialog, **Folder** tab: the Host select lists `This machine`, every SSH connection and every fleet node (today it only shows when there is more than one node). `FolderBrowser` gets a `connectionId` mode and browses remote directories through SFTP. Choosing a host that is both an SSH connection and a fleet node uses the fleet route (richer). Sidebar source icon: server badge for `ssh`. Unsupported panels (Git, LSP, knowledge, "run agent here") are hidden from `capabilities`, with a one-line hint "Make <host> a fleet node to enable".

## 6. Contracts of new HTTP surface

```
GET    /api/orgs/:orgId/hosts                      HostView[]                         fleet.read
POST   /api/orgs/:orgId/hosts                      create connection                  fleet.manage
GET    /api/orgs/:orgId/hosts/ssh-config           ImportedSshHost[]                  fleet.manage
POST   /api/orgs/:orgId/hosts/scan-key             {host,port} -> HostKeyEntry[]      fleet.manage
POST   /api/orgs/:orgId/hosts/test                 draft + trusted keys -> TestResult fleet.manage
POST   /api/orgs/:orgId/hosts/keys/generate        {name,comment?} -> {secretRef,publicKey}  secret.write + fleet.manage
GET    /api/orgs/:orgId/hosts/:hostId
PATCH  /api/orgs/:orgId/hosts/:hostId
DELETE /api/orgs/:orgId/hosts/:hostId?mode=connection|full
POST   /api/orgs/:orgId/hosts/:hostId/trust-key    {fingerprints[], confirmChanged?}
POST   /api/orgs/:orgId/hosts/:hostId/check
POST   /api/orgs/:orgId/hosts/:hostId/doctor       HostDoctorReport
POST   /api/orgs/:orgId/hosts/:hostId/fleet/provision | update | uninstall | restart   -> HostJob
GET    /api/orgs/:orgId/hosts/:hostId/jobs/:jobId?since=SEQ                          -> HostJob (log lines after SEQ)
POST   /api/orgs/:orgId/terminals                  {connectionId, cwd?}               terminal.open
POST   /api/orgs/:orgId/sources/attach-ssh         {connectionId, remotePath, name?, uiVisibility}   source.write
POST   /api/orgs/:orgId/browse-dirs                existing; body gains optional connectionId (mutually exclusive with hostId)
SSE frames:  hosts-changed {orgId} · host-job-changed {orgId, hostId, jobId, seq}
```

Register static routes (`ssh-config`, `scan-key`, `test`, `keys/generate`) before `:hostId` routes.

## 7. Phases

Rules for every phase: follow `AGENTS.md` (no comments, no default exports, kebab-case, `interface` for object shapes, Zod schemas, <=300 lines per file, English UI, no polling, no browser, no `git stash`). Gates per phase: `tsc --noEmit` for touched workspaces, `bun run lint:fix` (only on files you touched), server boot on a private port with a temp home (`DEV_HARNEYSYS_HOME=$(mktemp -d) DEV_SERVER_PORT=<free>`) after any controller/use-case/port/adapter/module change. Never touch the live dev stand (`:47473`). Each phase report lists: new names, deviations with reasons, deleted tests, gate output.

### P0. Foundation (one agent, lands first, sequential)

Goal: every seam fixed before fan-out.
Touch only: `packages/contracts/src/{hosts.ts,source.ts,index.ts}`, `packages/studio-shared/src/{events-watch.ts,terminal.ts}`, `apps/server/src/app/domain/host/**`, `domain/source/source-capabilities.ts`, `domain/machine/host-fs-layout.port.ts` and all its implementations/fakes, `infra/org-sqlite/**` (new files + one-line edits), `infra/hosts/{host-connection-repository.adapter.ts,host-job-store.adapter.ts,host-events.adapter.ts,hosts.module.ts}`, `packages/harnesys/src/domain/process-job.ts`, `packages/harnesys/src/application/process-jobs/ssh-*.ts`, `packages/harnesys/src/packs/shell/terminal-targets.ts`, `apps/server/src/app/infra/terminal/terminal-sessions.adapter.ts`, `domain/terminal/terminal-session.port.ts`, `api/api.module.ts` (one import line).

Tasks:
1. Contracts per §3.4. Add `capabilities` to the public `Source` DTO and `toPublicSource`. Add `SourceDistribution` `ssh` and fix every exhaustive switch the compiler reports plus the touch points in §7 P6.
2. Domain ports (abstract classes, exact names):
   - `HostConnectionRepositoryPort`: `list(orgId)`, `findById`, `findByName`, `insert`, `update`, `remove`, `setNodeId`, `setStatus`, `setFacts`, `setFleet`, `setHostKeys`.
   - `SshMasterPort`: `ensure(orgId, connectionId): Promise<SshMasterInfo>` where `SshMasterInfo = { controlPath: string; destination: string; port: number; args: readonly string[] }`; `status(orgId, connectionId): HostConnectionStatus`; `close(orgId, connectionId): Promise<void>`; `subscribe(listener): () => void`.
   - `HostExecPort`: `run(orgId, connectionId, input: { script?: string; argv?: readonly string[]; stdin?: string; timeoutMs: number }): Promise<{ code: number; stdout: string; stderr: string }>`.
   - `SftpPort`: `open(orgId, connectionId): Promise<SftpSession>`; `SftpSession` interface: `stat, lstat, readdir, readFile, writeFile, mkdir, rmdir, remove, rename, realpath, close`.
   - `HostKeyTrustPort`: `scan(host, port): Promise<HostKeyEntry[]>`, `knownHostsPath(orgId, connectionId): Promise<string>`.
   - `HostJobStorePort`: `create`, `get`, `update`, `appendLog`, `latestForHost`.
   - `HostEventsPort`: `subscribeHosts`, `emitHostsChanged(orgId)`, `subscribeJob`, `emitJobChanged(orgId, hostId, jobId, seq)`.
   - Pure: `domain/host/ssh-error.ts` `classifySshError(stderr, exitCode): SshErrorCode`; `domain/host/ssh-input.ts` `assertSafeSshDestination`; exceptions `HostNotFoundException`, `HostNameTakenException`, `HostConnectionException(code, message)`.
3. `HostFsLayoutPort`: add `runDir(): string`, `ensureRunDir(): string`; implement in the real layout (find it with `grep -rn "extends HostFsLayoutPort"`), update the 3 fakes. `runDir` = `<home>/run`. Add a startup guard: if `<runDir>/ssh/` plus 40 chars exceeds 100, fall back to `os.tmpdir()/harnesys-<uid>/run` and log once.
4. DDL + drizzle schema + ensure wiring for `host_connections`, `host_jobs` (precedent: browser credentials). Repository + job store + events adapters. `HostsModule` (`global: true`) provides these three only.
5. Engine (`packages/harnesys`): add optional `controlPath?: string` to `SshProcessJobTarget`. When set, `ssh-process-backend` does **not** create or check a master: it runs `ssh -S <controlPath> ...` and fails fast with the stderr if the socket is dead. `tryToRegistryTarget`/`toRegistryTarget` keep `controlPath` off the agent-facing schema (server-set only). Fix `defaultSshRuntimeDir()` to `${process.env.HARNESYS_HOME ?? `${HOME}/.harnesys`}/run/ssh` and make `terminal-sessions.adapter.ts` sweep use `layout.runDir()`. Legacy ad-hoc agent targets are otherwise unchanged.
6. `TerminalSessionsPort.create` input gains `target?: ProcessJobTarget`, `command?: string`, `title?: string`; `TerminalSessionRecord` gains `hostId?: string`; `targetLabelOf` appends `:port` when non-default.

Acceptance: types green across the monorepo; server boots; empty tables created; existing tests untouched and passing.

### P1. SSH connectivity core (parallel after P0)

Touch only: `infra/hosts/ssh/**`, `application/hosts/{test-host-connection,scan-host-key,trust-host-key,import-ssh-config}.use-case.ts`, `infra/hosts/ssh/ssh.module.ts`, `api/api.module.ts` (one import line).

**Spike gate first** (record results as a short comment-free note in the P1 report; stop and report if any fails): on a local sshd rig (§9.3) verify (a) `ssh -S sock -s dest sftp` through an existing master; (b) key with passphrase: `ssh-keygen -p -P pass -N '' -f copy` then key auth; (c) askpass password flow against an sshd with `PasswordAuthentication yes` (skip if impossible locally and mark UNVERIFIED); (d) master with `-R 127.0.0.1:P:127.0.0.1:Q` and `ControlPersist=yes` survives 10 minutes idle; (e) master with `ControlPersist=600` closes after idle.

Tasks:
1. `ssh-credentials.ts`: `withMaterializedCredentials(orgId, transport, fn)`: resolves refs through `SecretStorePort` (missing -> `SECRET_MISSING` naming the secret and "Open Vault"), writes temp files, strips passphrase, returns ssh args/env, deletes files in `finally`.
2. `host-key-trust.adapter.ts` (`HostKeyTrustPort`): `scan` runs `ssh-keyscan -T 5 -p <port> -t ed25519,ecdsa,rsa <host>` via `Bun.spawn`, parses, computes `SHA256:` fingerprints (sha256 of the base64-decoded key blob, base64 without padding); `knownHostsPath` writes `<run>/ssh/known_hosts/<connId>` from DB entries with the correct `[host]:port` form.
3. `ssh-master.adapter.ts` (`SshMasterPort`): per `(orgId, connectionId)` single-flight `ensure`. Control path `<run>/ssh/<12hex>.sock`. Spawns `ssh -MNf -S <sock> -o ControlPersist=600 -o ConnectTimeout=10 -o ServerAliveInterval=<keepAlive> -o ServerAliveCountMax=3 -o StrictHostKeyChecking=yes -o UserKnownHostsFile=<path> -o GlobalKnownHostsFile=/dev/null [-J proxyJump] <auth args> [-p port] user@host` asynchronously with a 20 s timeout; `-O check` to reuse a live master (adopt after restart). Classifies failures with `classifySshError`, writes `status` and emits `hosts-changed`. Tunnel mode (`connection.fleet.connectivity==='tunnel'`): add `-R 127.0.0.1:<tunnelPort>:127.0.0.1:<relayPort>`, `-o ExitOnForwardFailure=yes`, `ControlPersist=yes`, and a supervisor timer (20 s, local `-O check` only, no network from the UI) that re-ensures with backoff 1-30 s while the connection is desired-up. On `onModuleDestroy` send `-O exit` to every master it owns.
4. `host-exec.adapter.ts` (`HostExecPort`): `ensure` then `ssh -S <sock> ... -- /bin/sh -c`; script via stdin (`/bin/sh -s`), output cap 1 MB, timeout kill.
5. `ssh-config-parser.ts` (pure): `Host`, `HostName`, `User`, `Port`, `IdentityFile`, `ProxyJump`; wildcard hosts skipped; `Include` followed one level. Used by `import-ssh-config.use-case.ts`.
6. Use cases: `ScanHostKeyUseCase`, `TrustHostKeyUseCase` (changed key requires `confirmChanged`), `TestHostConnectionUseCase` (draft or saved; returns `HostFacts` collected by one `uname -sm; echo $HOME; echo $SHELL; cat /etc/os-release` script, plus status), `ImportSshConfigUseCase`.

Acceptance (on the rig): scan -> trust -> test returns facts; wrong key -> `AUTH_FAILED`; unknown host -> `HOST_KEY_UNTRUSTED`; edited known_hosts -> `HOST_KEY_CHANGED`; killed master is re-established by the next `ensure`; temp dir is empty after each call.

### P2. SFTP client (parallel after P0; needs only `SshMasterPort` signature)

Touch only: `infra/hosts/sftp/**`, `infra/hosts/sftp/sftp.module.ts`, `api/api.module.ts` (one import line).

Tasks:
1. `sftp-codec.ts` (pure): SFTP v3 packet encode/decode for INIT/VERSION, OPEN, CLOSE, READ, WRITE, LSTAT, FSTAT, SETSTAT, OPENDIR, READDIR, REMOVE, MKDIR, RMDIR, REALPATH, STAT, RENAME, READLINK, STATUS, HANDLE, DATA, NAME, ATTRS; attrs flags size/uidgid/perm/times. Status codes -> typed errors (`SftpNoSuchFile`, `SftpPermissionDenied`, `SftpFailure`, `SftpEof`).
2. `sftp-session.ts`: spawns `ssh -S <controlPath> -s <dest> sftp` (args from `SshMasterInfo`), framed reader over stdout, request-id map, max 64 in flight, `readFile` pipelined 32 KiB chunks (16 in flight), `writeFile` writes to `.<name>.harnesys-tmp-<rand>` then `posix-rename@openssh.com` (fallback remove+rename) and preserves the old mode, `readdir` returns name/kind/size/mtime/mode, `mkdir -p` helper, `remove` recursive helper. Closes on stdout end; surfaces `SFTP_UNAVAILABLE` when the server answers the subsystem request with failure.
3. `sftp.adapter.ts` (`SftpPort`): one cached session per connection, reopened after the master or the session dies, closed after 5 idle minutes.

Acceptance (rig): list, read 5 MB, write + overwrite keeping mode, rename, remove, mkdir, realpath, error mapping; 2 concurrent sessions on one master.

### P3. Hosts API, read model, page, add dialog (after P1 for test/trust; UI skeleton can start after P0)

Server touch only: `application/hosts/{create,update,delete,get,list}-host*.use-case.ts`, `list-hosts.use-case.ts`, `generate-ssh-key.use-case.ts`, `check-host.use-case.ts`, `hosts.use-case.module.ts`, `api/rest/hosts.controller.ts`, `api/rest/hosts.schema.ts`, `infra/events-watch/events-watch-bridge.ts` (+module import), `api/api.module.ts`.
Web touch only: `apps/webui/src/features/manage-hosts/**` (new), `shared/api/hosts.ts`, `shared/api/events.ts`, `shared/api/index.ts`, `shared/config/settings-nav.ts`, `shared/config/routes.ts`, `pages/settings/settings-page.tsx`, `app/routes.tsx`, `features/manage-fleet/*` (delete `fleet-page.tsx`, `fleet-hosts-table.tsx`, `fleet-invites-section.tsx`, `fleet-page-header.tsx`, `fleet-promote-panel.tsx`, `fleet-promote-sections.tsx` after moving what is reused; keep profiles, placement-queue, rotate dialog, host-status helpers), `shared/ui/secret-ref-field.tsx` (new).

Server tasks: use cases per §6. `ListHostsUseCase` composes `HostConnectionRepositoryPort`, the existing `ListFleetNodesUseCase` data, `FleetHubPort.listPresence`, `SshMasterPort.status`, source counts; for a linked connection whose node row is gone it clears `nodeId` (`fleet: 'none'`). `CreateHostUseCase` validates with `assertSafeSshDestination`, checks name uniqueness, requires trusted host keys unless `auth.method` flows through the dialog's trust step (the dialog always sends the trusted keys), audits. `GenerateSshKeyUseCase`: `ssh-keygen -t ed25519 -N '' -C <comment> -f <tmp>`, stores `secret:NAME` + variable `NAME_pub` through the existing Vault use cases (no direct store access), deletes tmp. `DeleteHostUseCase(mode)`: `connection` closes the master and deletes the row; `full` runs the uninstall job (P8) then `RemoveFleetNodeUseCase`. All use cases gate on relay role and `authorize(principal, 'fleet.manage' | 'fleet.read')`.
Events: `hosts-changed` frame emitted on every repository mutation, status change and node presence change; bridge subscribes in `onModuleInit`.

Web tasks: per §5.1-5.3. Query keys `['hosts', orgId]`, `['hosts', orgId, hostId, 'job', jobId]`. `watchHostsChanged` invalidates. Forms: react-hook-form + zod (`model/host-form-fields.ts`, input/output split as in `attach-source`). Use `dialog.open(...)`/`alert.confirm(...)` from `@/shared/services/overlay`, `Tabs`, `Sheet`, `settings-kit` components. Move invite/promote/rotate/disconnect/remove to the new components by importing the existing API client functions; do not re-implement them. After the move delete the old files and run `grep` for absence of `FleetPage`, `'fleet'` category, `settings/fleet`.

Acceptance: add an SSH host against the rig (agent auth and key-file auth), see it as a card with facts, edit it, check it, remove it; worker-role org shows the This machine card only. Hand-test by the user (no browser by the agent).

### P4. Terminals on hosts (after P1 + P3)

Touch only: `application/terminal/{create-terminal-session,create-host-terminal}.use-case.ts`, `terminal.use-case.module.ts`, `api/rest/terminals.controller.ts`, `infra/terminal/terminal-sessions.adapter.ts`, web `widgets/project-sidebar/ui/{terminal-section,terminal-row}.tsx`, `widgets/terminal-pane/**` (status bar badge), `features/ide/model/open-ide.ts`, `shared/api/terminals.ts`.

Tasks:
1. `CreateHostTerminalUseCase.execute({ orgId, connectionId, cwd?, principal })`: authorize `terminal.open`; `SshMasterPort.ensure`; build `ProcessJobTarget{kind:'ssh', host, user, port, controlPath}`; command `cd '<cwd>' && exec "${SHELL:-/bin/sh}" -l` when `cwd` is set (posix path validated, quoted with `escapeShSingleQuoted`), empty for the home shell; `TerminalSessionsPort.create({ projectId: '', orgId, cwd: <local tmp cwd = layout.home()>, target, command, title: connection.name })`; audit `host.terminal-opened`. `REST POST /orgs/:orgId/terminals`.
2. `CreateTerminalSessionUseCase` (source-level): resolve `sourceCapabilities(source).terminal`; for an `ssh` source delegate to the host-terminal path with `cwd = remotePath` (+ validated relative cwd via `path.posix`). Local behavior unchanged.
3. Sidebar menu per §5.5, `useOpenNewTerminal` gets `openHostTerminal(connectionId)`; tab `projectId` falls back to the org id (existing pattern). Row/status-bar badge from `record.target`/`record.hostId`.
4. Errors: `HostConnectionException` maps to 409 with `errorCode` = `SshErrorCode`; the toast shows `message` and an "Open Hosts" action for `HOST_KEY_*`/`AUTH_FAILED`/`SECRET_MISSING`.

Acceptance: terminal on the rig host opens, resizes, survives tab switches, stop/delete work, scrollback replays on reattach; two terminals share one master.

### P5. Content engine over `ContentFs` (parallel, independent of P1-P4)

Touch only: `apps/server/src/app/infra/content/**`, `domain/content/content-fs.ts` (new), specs for the golden test.

Tasks:
1. Inventory every export of `fs-content-ops.ts`, `fs-copy-ops.ts`, `fs-tree-walk.ts`, `fs-search-walk.ts`, `fs-content-search.ts`, `fs-content-replace.ts`, `path-jail.ts` and every caller (`local-fs.adapter.ts`, `worker-content.handler.ts`, `list-host-directories.ts`). Write the inventory in the P5 report.
2. `ContentFs` interface (async): `lstat, stat, readdir, readFile, writeFile(atomic, preserves mode), mkdir(recursive), remove(recursive), rename, copyFile?, realpath, readlink`. `LocalContentFs` over `node:fs/promises`.
3. Move all engine logic to `createContentEngine(fs: ContentFs)` returning the same operations the `OrgContentPort` needs (`tree, read, write, mkdir, remove, move, copy, stat, duplicate, download, search, replace`) with async path jail (`resolveSafe(fs, root, rel)`; same rules: no absolute, no `..`, symlink escapes rejected via `realpath`). Ops that are inherently local (`reveal`, `importPaths`) stay in `LocalFsContentAdapter` and are not part of the engine.
4. `LocalFsContentAdapter` and `WorkerContentHandler` call the engine with `LocalContentFs`. Delete the old sync functions after all callers move (cascading deletion).
5. **Golden test** (one of the allowed specs): build a fixture tree in a temp dir (nested dirs, `.gitignore`, symlink escape, binary file, big file), run tree/read/write(etag conflict)/search(regex, whole word, mask)/replace(dryRun + apply)/copy/move against the **old code from git** (capture JSON outputs before the refactor, commit them as fixtures) and assert identical output afterwards.

Acceptance: golden test green; local sources and fleet worker content behave identically (hand-test: open, edit, save, search, replace, copy in a local source).

### P6. SSH sources (after P2 + P3 + P5)

Touch only: `contracts/src/source.ts` consumers listed below, `domain/source/{source-capabilities.ts,source.error.ts}`, `infra/content/{ssh/*,routing-content.adapter.ts,routing-content.route.ts,routing-content.route.spec.ts}`, `infra/source/{source-registry.adapter.ts,source-location.adapter.ts}`, `application/source/{attach-ssh-source,browse-host-dirs,get-source-host-status,detach-source,to-public-source}*.ts`, `application/threads/resolve-run-placement.ts`, `domain/fleet/placement.ts`, `infra/runtime/packs/org-sources.pack.port.ts`, `api/rest/{sources,host-browse}.controller.ts`, web `features/attach-source/**`, `widgets/folder-browser/**`, `widgets/project-sidebar/ui/{source-root-icon,project-root-menu,explorer-content}.tsx`, `shared/api/{sources,projects,host-fs}.ts`, `features/manage-project-settings/ui/source-host-status-*.tsx`.

Tasks:
1. `SftpContentFs implements ContentFs` over `SftpSession` (realpath-based jail, root realpath cached per session). `SshContentAdapter` = engine + `SftpContentFs`, constructed per `(orgId, connectionId, remotePath)`.
2. `ContentRouteTarget` becomes a tagged union `{ kind:'local' } | { kind:'fleet'; hostId } | { kind:'ssh'; connectionId; remotePath }`. `RoutingContentAdapter.route()` adds the `ssh` branch; `contentRouteTarget` returns it for `distribution.kind === 'ssh'`; update the existing route spec. `importPaths`/`reveal` on ssh throw `SourceCapabilityUnavailableException`.
3. `AttachSshSourceUseCase` + `POST sources/attach-ssh`: validates the connection exists and trusted, `remotePath` absolute posix, directory exists via SFTP `stat`, inserts a source with `distribution: {kind:'ssh', connectionId, remotePath}`, `managed:false`, `vcs:null`; no materialization row. `BrowseHostDirsUseCase` gains the `connectionId` branch (SFTP `readdir` -> `HostDirectoryListing`); body schema allows exactly one of `hostId` / `connectionId`; `CreateHostDirUseCase` same.
4. Fix every place that branches on distribution kind (grep `host-bound`, `distribution.kind`, `boundHostId`): `source-registry.adapter.ts` (`parseDistribution` must not fabricate a host-bound for a known-but-new kind; unknown kinds keep the existing fallback), `source-location.adapter.ts` (throw `SourceCapabilityUnavailableException`), `ui-visibility.policy.ts`, `vcs-capability.ts`, `get-source-host-status.use-case.ts` (single pseudo-host = connection status), `detach-source.use-case.ts`, `placement.ts` + `resolve-run-placement.ts` (explicit reason `source-on-ssh-host` with the remedy text; a run on an ssh source fails fast, never crashes), `org-sources.pack.port.ts` (`connectionId` in the summary, `hostId: null`), the web mappers `shared/api/sources.ts` (`sourceBoundHostId`, `sourceDisplayPath` must not fall into the `remote:<folderId>` else-branch), `shared/api/projects.ts`, `source-host-status-matrix.helpers.ts`.
5. `Source.capabilities` computed in `toPublicSource` through `sourceCapabilities`. Gate every server entry point that needs a local path (git use cases via `GitWorktreeResolver`, LSP `lsp-query`, knowledge indexing, `files-watcher-source-bridge`, agent file access `org-runtime-file-access`) with the capability check **before** path resolution.
6. UI: Folder tab Host select, `FolderBrowser` `connectionId`, source icon badge, hide unsupported panels by `capabilities`, hint text, manual **Refresh** on the tree (no remote watcher; the tree also refreshes after our own writes).

Acceptance: attach `~/some/dir` from the rig as a source; browse, open, edit, save with etag conflict, create/rename/delete, search; terminal opens in the folder; Git/LSP panels are hidden; an agent run targeting it fails with the remedy text.

### P7. Doctor (after P1; parallel with P4-P6)

Touch only: `domain/host/{doctor-script.ts,doctor-parser.ts,doctor-checks.ts}`, `application/hosts/run-host-doctor.use-case.ts`, controller route, web `features/manage-hosts/doctor-panel.tsx`.

Tasks: one POSIX `sh` script (embedded as a TS string constant, read-only commands only) printing `key=value` lines: `os, arch, distro, kernel, home, shell, uid, sudo_n, curl, wget, tar, git, docker, docker_group, systemd, systemd_user, linger, launchd, disk_free_kb, harnesys_version, harnesys_service, relay_probe=<http code>, port_<N>=free|busy, sftp_subsystem`. `relay_probe` runs `curl -sS -m5 -o /dev/null -w '%{http_code}' <relayUrl>/api/health` (or wget). `doctor-parser.ts` (pure) maps it to `DoctorCheck[]` (decision rules: sudo or uid 0 required for deps/system service; arch in `x64|arm64`; os in `linux|darwin`; `release-asset-available` checked by the relay with a HEAD to the GitHub asset URL for the relay version). Facts are persisted back to the connection. Golden-fixture spec for the parser (one of the allowed specs).

### P8. Make fleet node (after P1, P3, P6, P7)

Touch only: `scripts/install.sh`, `.github/workflows/release.yml`, `domain/host/{provision-plan.ts,service-units.ts}`, `application/hosts/{provision,update,uninstall,restart}-fleet-node.use-case.ts`, `application/hosts/host-job-runner.ts`, `infra/hosts/provision/**` (embedded installer text, step executors), `infra/hosts/ssh/ssh-master.adapter.ts` (tunnel only), web `features/manage-hosts/{provision-wizard,provision-steps,fleet-tab}.tsx`.

**Spike gate first:** on the dev machine start a second `harnesys-host` with a temp `HARNESYS_HOME`, `SERVER_HOST=127.0.0.1`, another `SERVER_PORT`; `POST /api/discovery/pair` against a dev relay's invite; confirm it pairs without any local owner/login and the dialer connects within ~30 s. If pairing needs a local session, stop and report; the fix is an unauthenticated bootstrap path on loopback only, decided by the user.

Tasks:
1. `install.sh`: add `HARNESYS_VERSION` (-> `releases/download/v$VERSION`), `HARNESYS_LOCAL_DIR` (use pre-downloaded files, the "upload" mode), `--no-path-hint`, SHA-256 verification against a `harnesys-SHA256SUMS` release asset when present (fail if present and mismatching). `release.yml`: generate `harnesys-SHA256SUMS` over every binary and assets tarball and upload it. The relay embeds `install.sh` (`with { type: 'text' }`, precedent `application.yml`) and feeds it through ssh stdin; there is exactly one installer.
2. `provision-plan.ts` (pure): from `HostFacts`, doctor report and the user's wizard choices produce an ordered, idempotent list of steps `{ id, label, script, skipWhen }`. Steps: `preflight`, `deps` (apt/dnf/apk/pacman for `curl tar git ca-certificates`, optional `docker`; root or `sudo -n`), `install` (installer with `HARNESYS_VERSION = relay APP_VERSION`; skip when the same version is present), `configure` (data home `~/.harnesys`, env file), `service` (`service-units.ts`: systemd system unit when uid 0 or sudo, else systemd user unit with `loginctl enable-linger` when allowed, launchd agent on darwin, else `manual` and the exact command shown), `tunnel` (relay side: persist `fleet.connectivity='tunnel'`, `tunnelPort`, re-ensure the master with `-R`), `pair` (relay issues an invite through `IssueInviteUseCase` with `nodeName = connection.name`, 15-minute ttl; target runs `curl -sS -X POST http://127.0.0.1:<port>/api/discovery/pair -H 'content-type: application/json' --data @-` with the body from ssh stdin; `relayUrl` = direct hint or `http://127.0.0.1:<tunnelPort>`), `await-node` (wait on `FleetHubPort.hasPeer(nodeId)` up to 90 s via the existing presence events, not by polling HTTP), `link` (`setNodeId`, `setFleet`), `migrate-sources`.
   Service env: `HARNESYS_HOME`, `SERVER_HOST=127.0.0.1`, `SERVER_PORT=47474` (worker needs no inbound port), restart on failure.
3. `HostJobRunner`: persists each step transition and log lines in `host_jobs` (log capped at 64 KB tail, `seq` per line batch), emits `host-job-changed`; one active job per host; resumable (rerun skips `done` steps); on failure stops and keeps state. `ProvisionFleetNodeUseCase` returns the `HostJob` immediately and runs in the background.
4. Migrating sources: for each `ssh` source of this connection, update distribution to `host-bound{hostId: nodeId}` and enqueue `SOURCE_ATTACH{ sourceId, localPath: remotePath }` to the node through the existing command path (same code path as `AttachLocalFolderUseCase` for remote hosts; reuse, do not copy); the node reports materialization via the existing frames.
5. `Update`: reinstall the relay's version, restart the service, await node; offered when the node status is `incompatible` or `installedVersion != APP_VERSION`. `Restart`: `systemctl restart harnesys-host` / `launchctl kickstart`. `Uninstall`: stop + disable service, remove unit, remove binaries and assets, optionally remove the data home (explicit checkbox, default off), then the node is removed through the existing `RemoveFleetNodeUseCase` and the tunnel is dropped. Service logs are not a feature of their own: the UI opens a terminal on the host running `journalctl -fu harnesys-host` (or `tail -f` of the log file on launchd) through P4.
6. Web wizard per §5.4; Fleet tab per §5.3.

Acceptance (rig or a real VPS, user-run): fresh Linux box -> doctor -> wizard -> node appears online in Hosts; `Update` after bumping the relay version; `Uninstall` leaves the box clean; relay restart re-establishes the tunnel and the worker reconnects; SSH sources migrate and keep their ids.

### P9. Agent integration, docs, cleanup (last)

Touch only: `packages/harnesys/src/packs/shell/terminal-targets.ts` (+ `terminal-tools.ts` descriptions), `infra/runtime/packs/{ssh-host-gate.ts,org-pack-registrations.ts}`, `docs/`.

Tasks:
1. Agent `target:{kind:'ssh', host:'<connection name>'}` resolves a registered connection (server-side resolver injected through the shell pack ports, like `sshHostApproved`); the resolved target carries `controlPath`; unknown names keep the legacy ad-hoc path. The `ssh-host` allow/deny rules match the connection **name** for registered hosts and the raw host otherwise. Tool descriptions and error texts updated to match behavior (contracts are honest or not shipped).
2. Final cleanup: `grep` for absence of the deleted Fleet page, dead imports, unused exports; `bun run typecheck`, `bun run lint:fix`, `bun test`; boot verification.
3. **Live verification prompt** (required by `AGENTS.md` for agent-facing changes): the deliverable includes a self-contained prompt for a dev-stand thread that (a) lists registered hosts via the sources/terminal tools, (b) `terminal_spawn` with `target.host` = a registered connection name and runs `uname -a`, (c) tries an unregistered host and shows the ssh-host gate behavior, (d) references an ssh source and shows the `source-on-ssh-host` error text. It ends with explicit PASS/FAIL markers (expected strings, expected absence of local-path leakage).

## 8. Dependencies and parallelization

| Phase | Depends on | Can run in parallel with | Exclusive zones |
| --- | --- | --- | --- |
| P0 | none | none | contracts, domain/host, harnesys engine target, layout, DDL |
| P1 | P0 | P2, P5 | `infra/hosts/ssh/**` |
| P2 | P0 | P1, P5 | `infra/hosts/sftp/**` |
| P5 | none (touches only content) | P0-P4 | `infra/content/**` |
| P3 | P0 (skeleton), P1 (test/trust) | P2, P5, P7 | `manage-hosts/**`, `hosts.controller.ts` |
| P7 | P1 | P3-P6 | `domain/host/doctor-*`, doctor panel |
| P4 | P1, P3 | P6, P7 | terminal files |
| P6 | P2, P3, P5 | P4, P7 | sources, routing, attach dialog |
| P8 | P1, P3, P6, P7 | none | provisioning, installer, wizard |
| P9 | all | none | agent packs, docs |

`api/api.module.ts` and `events-watch-bridge.ts` are touched by several phases with one-line additive edits; rebase, never rewrite the file.

## 9. Verification

### 9.1 Allowed specs (the only tests to write; AGENTS says no coverage chasing)

1. SFTP codec golden fixtures (P2).
2. `classifySshError` table (P0/P1, stderr fixtures).
3. `ssh-config-parser` (P1).
4. Doctor parser golden fixtures (P7).
5. Provision plan builder: facts/doctor combinations -> step lists (P8).
6. Content engine golden test against fixtures captured from the old code (P5).
7. `sourceCapabilities` matrix (P0).

### 9.2 DI and boot

Every server phase ends with a boot on a private port and temp home. Typical failure: `Cannot resolve dependency ... metadata erased the token to Object (type-only import)`. All ports/adapters/use cases/controllers are imported by value.

### 9.3 SSH rig (no Docker needed)

```
D=$(mktemp -d); cd $D
ssh-keygen -q -t ed25519 -N '' -f hostkey; ssh-keygen -q -t ed25519 -N '' -f userkey
cp userkey.pub authorized_keys; chmod 600 authorized_keys
cat > sshd_config <<EOF
Port 2299
ListenAddress 127.0.0.1
HostKey $D/hostkey
AuthorizedKeysFile $D/authorized_keys
PidFile $D/sshd.pid
UsePAM no
PasswordAuthentication no
PubkeyAuthentication yes
StrictModes no
Subsystem sftp /usr/libexec/sftp-server
LogLevel ERROR
EOF
/usr/sbin/sshd -f sshd_config -E $D/sshd.log
```

Connect as the current user to `127.0.0.1:2299` with `userkey`. Stop with `pkill -f "sshd -f $D/sshd_config"` and remove `$D`. Keep the rig path short (unix socket limit). Linux target for P8 is a real VPS or a Linux VM; the macOS rig covers P1-P7.

### 9.4 Hand-test checklist for the user (after each UI phase)

P3: add host (agent, key-file, vault key, generated key), trust prompt, edit, remove. P4: terminal from the menu. P6: attach remote folder, edit/save, search, hidden panels. P8: full wizard on a VPS, update, uninstall.

## 10. Decisions to confirm (defaults chosen; veto before P0 starts)

1. **No new capability.** Management = `fleet.manage`, terminals = `terminal.open`, files = `source.*`. Operators who have `terminal.open` can open shells on any registered host. A dedicated `host.connect` capability is the alternative; it costs a preset change and older members would need it granted.
2. **Windows relay is unsupported** for SSH hosts (Win32-OpenSSH has no ControlMaster). Doctor/Test report `SSH_BINARY_MISSING` or "unsupported platform".
3. **SSH sources are files + terminal only** in v1: no git, LSP, knowledge indexing, agent runs, file watcher (manual refresh). Remote git is a separate follow-up on `HostExecPort`; it is also missing for fleet nodes today. Search over SFTP is generic (reads files, capped, `truncated` flag); remote `rg`/`grep` acceleration is an additive `ContentFs` capability later.
4. **Persistent remote terminals (tmux)** are not in v1; `CreateHostTerminalUseCase` already takes a `command`, so `tmux new -A -s <id>` is an additive toggle.
5. **Reverse tunnel is the default** when the relay is not reachable from the target (typical desktop relay). Consequence: the fleet node is online only while the relay is up.
6. **Release checksums**: a small CI change (`harnesys-SHA256SUMS`) and installer verification are part of P8.
7. **Node name is fixed at enrollment** (no rename exists in fleet); the host name is editable and is what the UI shows first.
8. **Docker transport** is reserved in the union and the "Add host" menu, not implemented.

## 11. Out of scope / explicitly not built

Docker transport, SSH port-forward UI, SFTP transfer manager (upload/download progress UI), multi-user shared key rotation, remote git/LSP/knowledge, tmux, custom provisioning scripts ("Modify script"), Windows targets, host groups/tags, org-wide SSH key inventory page beyond the Vault.
