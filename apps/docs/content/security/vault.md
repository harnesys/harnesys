---
title: "Vault and secrets"
order: 4
description: "Encrypted secrets and readable variables stored by organization, their naming and references, use in providers, hosts, and add-ons, rotation, and access."
---

## Encrypted secrets

The Vault stores secrets per organization. Two kinds exist: **Secret** and **Variable**.

- A **Secret** is write-only. The list API returns only its name and kind; the value is never returned to clients after saving. Providers, MCP servers, SSH hosts, and add-ons reference it by name (for example `secret:OPENAI_API_KEY`) and the relay resolves the value internally.
- A **Variable** is a non-secret value. It is encrypted at rest like a secret, but the list API returns its value and the UI shows it in an editable text area.

Both kinds are encrypted before storage with AES-GCM:

- 12-byte random IV per write,
- the storage key (`secret:NAME` or `var:NAME`) used as additional authenticated data,
- 128-bit authentication tag,
- a 32-byte master key from `HARNESYS_MASTER_KEY` if set, otherwise loaded or generated once at `$HARNESYS_HOME/master.key` with mode `0600`.

Stored ciphertext cannot be decrypted with a different master key; reads fail with `SecretLockedException`. The largest value is 64 KiB (`SecretValueTooLargeException`).

To add an entry, open **Settings → Secrets** and click **New entry**:

1. **Name** — required. It must be 1–64 characters: start with a letter, then letters, digits, `_`, or `-`. Names are case-sensitive and unique across both secrets and variables; saving a name already used by the other kind returns a conflict (`name "X" already used as secret; names are unique across secrets and variables`).
2. **Kind** — **Secret** or **Variable**.
3. **Value** — required, non-empty. The form shows the reference that will be used: `secret:NAME` or `var:NAME`.

## Readable variables

Variables are intended for shared non-secret configuration such as a base URL, default model name, or public key. The Vault UI lists them in a separate **Variables** section, opens an entry in a detail sheet with its value loaded in an editable field, and saves replacement values immediately. The `GET /api/orgs/:orgId/vault` response includes `value` for variables only.

## Scoping

- Vault entries are scoped to one organization; there is no global Vault. Every lookup uses the organization id as part of the storage key and query.
- Files, runs, workers, and add-ons do not receive the whole Vault. The relay resolves only the names requested by an authorized consumer. For example, a worker holding the active lease for a run can request values by name for that run (see below).
- Provider API keys are stored in the Vault as secrets and the provider record stores a `secret:NAME` reference. The Vault UI shows which providers use a secret under **Used by**.
- SSH host authentication references Vault secrets in the connection transport. Generated SSH keys create both `secret:<name>` and `var:<name>_pub`.
- The Vault reference syntax accepted by host authentication is `secret:NAME` with `NAME` matching `^[A-Za-z][A-Za-z0-9_-]{0,63}$`. Variables are referenced as `var:NAME`.

## Using secrets in tools and add-ons

- **Providers** — the API key field accepts a Vault secret reference; the relay resolves it at call time. Deleting a secret used by a provider stops resolution until a new value is created.
- **SSH hosts** — password, private key, and passphrase fields select Vault secrets through the secret reference picker. The value is read only when the relay opens the SSH connection. Editing a host validates that the referenced secrets still exist.
- **Fleet runs** — a worker node can call `POST /api/fleet/secrets/resolve` with its bearer token and a body containing `runId` or `operationId` plus `names`. The relay verifies that the node owns the active, unexpired, incomplete claim for that run (or holds a valid, consumed source operation grant for a single credential ref), then resolves each requested name as a secret first, then as a variable. Machine-readable response: `{ "values": { "NAME": "value" } }`. Secrets are never included in pushed configuration snapshots.
- **MCP servers and add-ons** — configuration fields reference Vault names; the server resolves them for that integration at runtime. Add-on permissions and grants are configured in **Settings → Add-ons**; see [Integrations](/integrations/).
- **CLI host flows** — do not require direct Vault access; they call the local host API using the signed-in CLI session.

## Rotation

- **Replace a secret** — open the entry in **Settings → Secrets**, enter a new value, and click **Replace value**. The ciphertext, IV, and tag are overwritten; the entry name and kind stay the same. Consumers resolve the new value on their next request. The UI notes that a replaced secret is not re-displayed.
- **Update a variable** — open it, edit the value, and click **Save value**; the stored value is replaced immediately.
- **Delete an entry** — the confirmation warns which providers use the secret, and that anything referencing it stops resolving until recreated. Variables left missing resolve empty. Deleting a secret does not rotate it; recreate or replace instead to keep consumers working.
- **Master key** — rotating `HARNESYS_MASTER_KEY` or deleting `master.key` makes existing encrypted values unreadable because no re-encryption migration is performed in code. Back up the master key with any database backup you intend to restore on another machine; organization backup archives keep secrets encrypted with this machine's key.

There is no version history or automatic rotation scheduler in the Vault; rotation is a manual replacement of the value.

## Access control

- All Vault HTTP endpoints are under `/api/orgs/:orgId/vault`, use `OrgAccessGuard` (user session, matching org path/header, existing membership), and check capabilities in the vault use cases: `GET` requires `secret.read`, while `PUT /api/orgs/:orgId/vault/:name` and `DELETE /api/orgs/:orgId/vault/:name` require `secret.write`. Without the capability the API returns `403 FORBIDDEN` with `<capability> capability is required`. Owners and admins have both capabilities in the role presets; operators and viewers have neither, and custom memberships need the capability explicitly.
- Secrets are write-only through the API and UI; values are not returned in list responses, error messages, or audit rows.
- Runtime consumers resolve secrets server-side as described in **Using secrets in tools and add-ons**. A worker sees only the secret names in its task envelope, not values, until it resolves them for an active run.
- The Vault UI marks secrets **Write-only** and variables **Readable**, and shows which providers reference a secret. The Vault page is available under **Settings → Secrets** (the nav labels this category **Secrets**).

Related pages: [Security model](/security/), [Boundaries and isolation](/security/boundaries/), [SSH hosts](/fleet/hosts/), [Environment variables](/reference/env/).
