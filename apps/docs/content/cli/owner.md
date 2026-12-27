---
title: "owner init"
order: 3
description: "Creating the first owner account on a local host through the CLI and the security boundary behind it."
---

# owner init

## Syntax

```text
harnesys owner init
```

`owner init` has no flags. It prompts for three values:

1. `login: ` — trimmed, non-empty.
2. `name: ` — trimmed, non-empty.
3. `password: ` — non-empty; hidden on a TTY, visible line when stdin is not a TTY.

It then sends:

```http
POST <localOrigin>/api/session/owner/init
Content-Type: application/json

{ "login": "<login>", "name": "<name>", "password": "<password>" }
```

with a 10-second timeout. `<localOrigin>` is resolved from `<HARNESYS_HOME>/config.json`:

1. `host.publicOrigin` if it is a non-empty string (trailing slashes stripped),
2. otherwise `http://<host.listen>` if `host.listen` is a non-empty string,
3. otherwise `http://127.0.0.1:47474`.

If the host is not reachable the command prints `harnesys: local host is not reachable at <origin>` and exits `1`. HTTP `409` is reported specifically as `harnesys: owner already exists`. Other non-2xx responses use the shared error formatter (`harnesys: owner init failed: <errorCode> — <message>` or `HTTP <status> <body preview>`). Success prints:

```text
owner <login> created at <origin> (<userId>)
```

`owner init` does not create a session file and does not require an existing one. It is an HTTP call to the local host, not direct database access.

## First owner

The host allows this endpoint only while the identity database has no users. Once any user exists, `InitOwnerUseCase` raises `OwnerAlreadyInitializedException` and the CLI receives `409`. The WebUI onboarding flow and the host's environment bootstrap (`OWNER_PASSWORD`, `OWNER_LOGIN` default `owner`, `OWNER_NAME` default `Owner`) create the same first owner. The environment bootstrap runs after module initialization and ignores `OWNER_PASSWORD` with an info log when users already exist; the CLI route is the interactive equivalent when you have not configured that variable.

Practical flow for a fresh host:

```sh
harnesys-host                # start the API, default 0.0.0.0:47474
harnesys owner init          # answer login, name, password once
```

If the host is the desktop app or already initialized, use the existing account; `owner init` will answer `owner already exists`.

## Security

- The password is hidden only when stdin is a TTY. Do not pipe secrets into `owner init` on a shared terminal or log them; use the host's `OWNER_PASSWORD` environment or the WebUI onboarding if you need non-interactive bootstrap.
- Requests go to the local origin derived from `config.json`. If `host.publicOrigin` is set to a public HTTPS URL, the request is sent there instead of loopback; make sure that URL reaches the same host. Plain `http://127.0.0.1:47474` is loopback only.
- `harnesys host doctor` expects `config.json` at `0600`; the host creates and rewrites `config.json` with mode `0600` (atomic temp-file rename) and `machine.json`/identity files with `0600`. Fix permissions if `doctor` reports them.
- `owner init` does not store credentials. After creation, sign in through the WebUI or run `harnesys login <relayUrl>` to save a CLI session.
- The first owner receives the owner capability set; account lockout, sessions, and member roles are documented in [Accounts](/security/accounts/) and [Members](/security/members/).
