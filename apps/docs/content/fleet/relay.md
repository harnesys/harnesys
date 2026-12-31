---
title: "Relay and connect"
order: 4
description: "How the relay address is derived, how workers join it, and where to find reverse proxy and deployment setup."
---

## Public URL

The relay listens on `SERVER_HOST` / `SERVER_PORT` (default `0.0.0.0:47474`), while the machine configuration records its local listen address as `127.0.0.1:<port>`. The public address used in invite cards, join commands, the host summary, and CLI defaults is resolved in this order:

1. **`PUBLIC_URL`** — if set, its value is trimmed of trailing slashes and stored as the machine's `publicOrigin`. It is used by the relay URL hint (`connectInfo.relayUrlHint`), the hosts page relay line, invite cards, CLI local origin, and preview/notification URL code.
2. **Machine config `publicOrigin`** — if `PUBLIC_URL` is empty and `config.json` has a stored `host.publicOrigin`, that value is used.
3. **Listen address** — `http://<host.listen>` from the machine config.
4. **Localhost fallback** — `http://127.0.0.1:<port>`.

`GET /api/fleet/connect-info` returns:

```json
{
  "port": 47474,
  "publicOrigin": "https://harnesys.example.com",
  "lanAddresses": ["192.168.1.10"],
  "relayUrlHint": "https://harnesys.example.com"
}
```

`port` is parsed from the listen address (falling back to `47474`); `lanAddresses` lists non-internal IPv4 addresses of the relay machine; `publicOrigin` is `null` when neither `PUBLIC_URL` nor stored `publicOrigin` is set.

In the UI, the relay address appears in:

- **Settings → Hosts** summary bar (`relay <url> · org <id prefix>`),
- the **This machine** card,
- **Worker invites** join cards and the invite dialog's Relay URL hint,
- the worker's relay link page after joining.

Set `PUBLIC_URL` when the relay is reached through a domain or reverse proxy, so invite codes and CLI instructions contain the address other machines can actually reach. The full environment reference is in [Environment variables](/reference/env/).

## Relay link

On a worker machine, the organization is not served locally. When the active organization is a worker entry, the app shows the **relay link** panel instead of the desk:

- the organization name and role (`worker`),
- node status text `paired, serves the relay only`,
- the relay URL as a link,
- **Open desk on relay** (navigates to the relay URL),
- **Pair another organization** (opens the join page).

Worker identity and machine org entries store the relay URL used to reach the relay. Changing that address later is done with `harnesys host retarget --org <orgId> <newRelayUrl>` or `POST /api/discovery/retarget` on the worker; see [Retargeting](/fleet/fleet/#retargeting).

## Connect flow

Joining a worker to a relay is a three-value exchange: **relay URL**, **organization id**, and **invite code**.

1. On the relay, **Settings → Hosts → Invite worker** issues a one-time code for a worker name (default TTL 15 minutes, rate limit 10 per organization per minute). The dialog shows the join card and copies it.
2. On the target machine, open the first-run gate and choose **Join with invite**, or open the join page from the organization switcher if a relay org already exists. Fill in the three values plus the machine name (default `worker`).
3. The target's local host `POST /api/discovery/pair` validates the URL (`http://` or `https://`), requires that this machine has no identity or org entry for that org id (`AlreadyEnrolledException`), and sends `{ code, nodeName, nodeId }` to `<relayUrl>/api/fleet/enroll` with `X-Org-Id`.
4. The relay normalizes the code to uppercase, verifies the invite is active and unused, enforces a unique node name, inserts the node with role `worker`, marks the invite used, and returns `{ nodeId, token, ticketKey, orgId, orgName, description }`.
5. The worker stores the identity in `nodes/<orgId>.json` (mode `0600`) and the machine org entry (role `worker`, relay URL), sets it active, and returns the worker role. The desk then shows the relay link page.

```mermaid
sequenceDiagram
  participant RelayUI as Relay UI or CLI
  participant Relay as Relay host
  participant Worker as Worker host
  RelayUI->>Relay: Invite worker
  Relay-->>RelayUI: One-time invite code and join card
  RelayUI->>Worker: Open Join with invite and enter relay URL, org id, code and machine name
  Worker->>Relay: POST /api/fleet/enroll with X-Org-Id, code, nodeName and nodeId
  Relay->>Relay: Verify invite and unique name, insert worker node, mark invite used
  Relay-->>Worker: nodeId, token, ticketKey, orgId, orgName and description
  Worker->>Worker: Store nodes/orgId.json with mode 0600 and worker machine org entry
  Worker-->>RelayUI: Relay link page
  Worker->>Relay: Authenticated fleet connection and heartbeats
```

The worker connects to the relay over its authenticated fleet connection and sends heartbeats. The relay lists it under **Settings → Hosts** and **Settings → Execution**. No SSH connection is required for an invited worker; an SSH connection can be attached later if you want to manage its service, read logs, or uninstall it.

An SSH host can also be provisioned into a worker; that flow also opens an optional reverse tunnel and migrates SSH sources. It is described in [Fleet and workers](/fleet/fleet/#provision-over-ssh).

## Reverse proxy

The relay serves the API and the web UI can be served by the companion web proxy (`harnesys-web`). For HTTPS deployments, terminate TLS at a reverse proxy and set `PUBLIC_URL` to the external URL. When the proxy is on a different host than the API, the documented deployment options are Docker Compose and the single-container images under `deploy/`.

Examples of what the deployed pieces expose:

- API server: port `47474` by default (`SERVER_HOST`, `SERVER_PORT`).
- Web proxy: `HARNESYS_WEB_PORT` (default `8080`) with `HARNESYS_UPSTREAM` defaulting to the API port.
- Browser previews use `PUBLIC_URL` plus `PREVIEW_SUBDOMAIN_PREFIX` (default `preview`, producing `<token>.preview.<hostname>`); wildcard DNS/TLS must match the chosen hostnames.

Deployment-specific settings, volumes, compose services, and environment files belong to the install documentation:

- [Server binaries](/install/server/) — running `harnesys-host`, `harnesys-web`, system services, reverse proxy, and pairing workers.
- [Docker](/install/docker/) — compose deployments.
- [Deploy on Dokploy](/install/dokploy/) — single-container deployment, domain and TLS.
- [Requirements](/install/requirements/) and [Environment variables](/reference/env/).

At the API level, session refresh cookies use the `harnesys.refresh` cookie scoped to `/api/session`, `HttpOnly`, `SameSite=Strict`, and `Secure` when the request URL is HTTPS. The refresh token can also be sent in the `x-refresh-token` header.

## Multi-node topologies

Common arrangements supported by the code:

| Topology | How it works |
| --- | --- |
| Single machine | The relay is also the local execution node. The local profile runs on the relay; no worker is needed. |
| Relay plus invited workers | Workers join with invite cards and connect outbound to the relay URL. Best when workers can reach the relay directly (public URL or LAN address). |
| Relay plus SSH-provisioned workers | The relay reaches targets over SSH and installs `harnesys-host`. Direct connectivity still has the worker reach the relay; reverse tunnel connectivity works when the worker is behind NAT and depends on the relay's SSH tunnel staying up. |
| Relay plus localhost-only services | Run workers on machines that reach the relay's LAN address; `connect-info.lanAddresses` reports the relay's non-internal IPv4 addresses. |
| Relay migration | Promotion moves the relay role to an enrolled worker and leaves the old relay as a worker pointing at the new relay URL. See [Promoting a relay](/fleet/fleet/#promoting-a-relay). |
| Shared Postgres | When storage is Postgres, organizations share the database service. Promotion still transfers the identity slice and data archive and switches roles, but skips the database file import. Database deployment is in [Server binaries](/install/server/) and [Docker](/install/docker/). |

Node configuration stays in sync through versioned execution snapshots pushed from the relay to connected workers; each worker must acknowledge the current revision before remote runs are placed on it. Sources that are not host-bound can be materialized on multiple nodes, while host-bound sources only run on their owning node. Fleet status, sync states, and placement behavior are covered in [Fleet and workers](/fleet/fleet/) and [Execution and placement](/fleet/profiles/).
