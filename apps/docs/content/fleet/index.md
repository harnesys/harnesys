---
title: "Hosts and fleet overview"
order: 0
description: "How an organization's relay, SSH hosts, fleet workers, and execution profiles fit together."
---

## Relay

Every organization runs on one relay machine. The relay stores the organization database, files, desk data, and run history, and it is the only node that serves the organization UI. On the relay host, the local machine appears in **Settings → Hosts** as the **This machine** card with the **Relay** role and the relay URL.

The relay can also be a worker host: runs placed on the local execution profile execute on the relay itself. A worker node stores only its node identity (`$HARNESYS_HOME/nodes/<orgId>.json`) and any source files materialized on it; it does not host the organization database or desk.

A relay can be moved to another machine later with relay promotion, described in [Fleet and workers](/fleet/fleet/#promoting-a-relay).

## Local hosts

The local host is always present and cannot be removed or edited like an SSH connection. Its card shows the role, version, relay address, and online status. From **Settings → Hosts** a member on the relay can:

- **Invite worker** — issue a one-time invite code for another machine.
- **Add host** — store an SSH connection to a machine the relay can reach.
- **Promote relay** (relay only, under **Advanced**) — start moving the relay role to a worker.

A worker organization shows only its own **This machine** card with a **Worker** role, a **Leave organization** button, and under **Advanced** an **Accept promote** form.

## SSH hosts

An SSH host is a machine reached over SSH from the relay. Adding one stores the connection details, a trusted host key, and credential references, and then tests the connection. An SSH host provides:

- terminal sessions opened over SSH from the relay,
- remote folder browsing over SFTP,
- folder sources backed by a path on the remote machine,
- host doctor checks,
- the target for the **Make fleet node** provisioning wizard, which installs and pairs a `harnesys-host` worker over SSH.

SSH hosts do not execute agent runs on their own. Sources distributed as `ssh` cannot be placed for runs; the placement error asks you to make the host a fleet node. See [SSH hosts](/fleet/hosts/) for setup and [Host files, jobs, and skills](/fleet/browse/) for terminal, source browsing, and provisioning jobs.

## Fleet workers

A fleet worker is a machine running the `harnesys-host` process that connects to a relay and accepts placed work. Workers are created in two ways:

1. **Invite and join** — the relay issues a one-time code; the other machine joins with the relay URL, organization ID, and code.
2. **Provision over SSH** — from an existing SSH host, the relay installs `harnesys-host`, optionally opens a reverse tunnel, pairs the worker, waits for it to come online, links the host to the node, and moves SSH sources to the worker.

The relay sends each worker a configuration snapshot (agents, sources, hosts, providers, models, file rules, runtime settings) and tracks whether the worker has accepted the current revision. Workers report presence by heartbeat, and the relay routes commands such as run placement and source materialization over the worker connection. See [Fleet and workers](/fleet/fleet/).

## Execution profiles

An execution profile is a named pool of nodes with an isolation mode:

- **Host** isolation runs agents directly on the selected node.
- **Container** isolation runs each agent in a Docker workspace on the node, using either the default `node:22-bookworm` image or a configured image.

Profiles select where runs execute; the organization default profile is the fallback, an agent can override it, and issue rules and threads can select a profile explicitly. Placement also checks node presence, source readiness, host-bound source location, and Docker availability, and queues runs that have no eligible node. Capacity limits decide when a run is admitted at all. See [Execution and placement](/fleet/profiles/).

## Where to go next

| Task | Page |
| --- | --- |
| Add an SSH machine, credentials, terminal, sources | [SSH hosts](/fleet/hosts/) |
| Invite or provision workers, configure sync, promote a relay | [Fleet and workers](/fleet/fleet/) |
| Profiles, placement queue, capacity, drains | [Execution and placement](/fleet/profiles/) |
| Public URL, worker join flow, reverse proxy | [Relay and connect](/fleet/relay/) |
| Diagnose a host before provisioning | [Host doctor](/fleet/doctor/) |
| Host browser/jobs/skills details | [Host files, jobs, and skills](/fleet/browse/) |
| Scoping secrets used by hosts and fleet | [Vault and secrets](/security/vault/) |
| Permission checks around fleet actions | [Members and roles](/security/members/) |
