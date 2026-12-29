---
title: "Accounts and sessions"
order: 1
description: "Creating the first owner, signing in, profile and password settings, session management, and accepting member invites."
---

## Sign up and sign in

The first-run sign-in screen is at `/login`; the first-owner setup screen is at `/signup` (the app redirects to `/login` once an owner exists). Accounts are local to the relay installation: there is no email field and no self-service sign-up after the first owner.

To create the first owner:

1. On the machine running the relay, open `/signup` (or run `harnesys owner init` locally).
2. Enter a **Login**, optional **Name** (defaults to the login), and **Password**.
3. Click **Create owner account**. The app creates the user and signs in with the same credentials.

First-owner setup is restricted to loopback clients (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`); requests through another address return `FORBIDDEN: Owner setup is only available from the machine running Harnesys`. It works only while no users exist; a second attempt returns `OWNER_ALREADY_INITIALIZED`. The CLI command `harnesys owner init` prompts for the same fields through the local host. See [Owner commands](/cli/owner/).

To sign in, enter **Login** and **Password**. The password field hint directs a forgotten password to a member with `member.manage`, who can reset it from **Settings → Members** (see below); owner init refuses once any user exists and is not a password-reset path.

### Login protection

- 5 failed attempts for the same login within 15 minutes lock the login for 15 minutes (`ACCOUNT_LOCKED` with `retryAfterSec`).
- 30 failed attempts from the same source IP within 15 minutes rate-limit the source (`LOGIN_RATE_LIMITED`).
- Successful password check clears the login failure records. Source IP failures stay until the window expires.
- When two-factor authentication is on, the password step returns a short-lived challenge. The session starts only after a valid authenticator or backup code.
- Unknown logins still perform a password hash comparison to avoid a timing difference.
- Failed, locked, and rate-limited attempts are recorded in the identity audit table, not the organization audit.

## First owner

The owner is the first user and becomes owner of organizations they create. Creating an organization from onboarding adds the creator as a member with the full owner capability preset. After the owner creates an organization, they can invite other people from **Settings → Members**; each invite carries its own capability set and can create a new account or attach to an existing login.

If the machine already had organizations before users were introduced, the single-user compatibility path grants that sole user owner access to relay organizations that have no memberships (`repairCreatorMembership`), and the org list shows every organization when the relay has only one user. With multiple users, the org list shows only organizations the user is a member of.

## Profile and password

Open **Settings → Account** for the signed-in user.

**Profile** section:

- **Avatar** — upload PNG, JPEG, or WebP up to 10 MB; stored as a base64 data URL (max 700,000 characters); can be removed.
- **Color** — named entity color or `#rrggbb` hex, used for the initials avatar when no image is set.
- **Name** — required, 1–100 characters, shown next to messages and sessions.
- **Login** — read-only; the login cannot be changed.
- **Role** — your role in the current organization (derived from your capability set: owner, admin, operator, viewer, or custom).

**Password** section:

- Enter **Current password**, **New password**, and **Repeat new password**.
- The new password must differ from the current one (`New password must differ from the current one`).
- Saving changes the hash and revokes all other session families; this device stays signed in.
- A wrong current password records `password_change_failed` in identity audit and returns `INVALID_CREDENTIALS`.

## Two-factor authentication

**Settings → Account → Two-factor authentication** enrolls an authenticator app.

1. Enter the current password and click **Generate QR code**.
2. Scan the QR code, or type the secret into the authenticator app.
3. Enter the 6-digit code and click **Enable two-factor authentication**.
4. Save the eight backup codes. Each code works once and is not shown again.

The next sign-in asks for a code after the password. The WebUI, the CLI (`authenticator code:`), and invite acceptance all use that step. Disable asks for the current password and a current authenticator or backup code.

## Screen lock

**Settings → Account → Screen lock** sets a 4–6 digit code and an idle timeout of 1, 5, 15, 30, or 60 minutes.

After the browser is idle for that long, the desk is covered. Unlock sends the code to the host. Five wrong codes in 15 minutes lock further attempts for 15 minutes. **Sign out** on the lock screen ends the session. Removing the lock requires the account password. A reload keeps the cover up until the code is entered or the lock is removed.

## Sessions

**My sessions** lists active session families for the user with:

- family id prefix, current-device marker, last active time, idle expiry, and absolute expiry,
- a **Revoke** button on other devices,
- **Sign out everywhere** to revoke all sessions including this device.

Session lifetimes:

| Token | Lifetime | Notes |
| --- | --- | --- |
| Access token | 10 minutes | Sent as `Authorization: Bearer <token>`; `SessionGuard` rejects it after the 10-minute window even if the refresh session is still valid. |
| Refresh token | 7 days idle, 30 days absolute | Rotated on every refresh; reuse of a consumed token revokes the whole family. Stored in the `harnesys.refresh` HTTP-only cookie scoped to `/api/session` (`Secure` on HTTPS or `x-forwarded-proto: https`), or sent in `x-refresh-token`. |

**Sign out** (logout) revokes the current session family and clears the refresh cookie. Revoking another session only works for a family owned by the current user. Password changes and member password resets revoke sessions as described above. Removing a member from their last organization, or deleting their last organization, revokes all their sessions. Relay promotion revokes existing session families for organization members after the move.

The CLI stores its session in `$HARNESYS_HOME/session.json` with mode `0600` after `harnesys login <relayUrl>`; it uses the same login endpoint and refresh cookie. See [CLI login](/cli/login/).

## Invites

People join an organization through a member invite issued from **Settings → Members → Invite member**.

1. A member with `member.invite` opens **Invite member**, selects a preset role or individual **Capabilities** (at least one), and clicks **Create invite**.
2. The dialog returns a one-time link of the form `<origin>/accept?code=<code>`. The link works once and expires in 24 hours. The dialog can copy it, and active invites can be copied or revoked later from the **Invites** panel on the Members page.
3. The invitee opens the link, sees **Accept an invite**, and fills in **Invite code** (prefilled from the URL), **Login**, and **Password**.
   - If the login does not exist, a new account is created with that login and password and the display name set to the login.
   - If the login exists, the password must match the existing account; otherwise the page returns `This login already exists with a different password`.
4. Accepting marks the invite used, upserts the membership with the invite's capabilities, signs the invitee in, and redirects to the organization desk.

An invalid, expired, or used invite returns HTTP 410 and the page shows **Invite unavailable**. `POST /api/invites/preview` verifies a code and returns the organization id, capabilities, and expiry; `POST /api/invites/accept` accepts it. Only codes issued before acceptance appear in the Invites panel; accepted invites cannot be revoked and expired invites cannot be copied.

### Resetting a member's password

A member with `member.manage` can click **Reset password** next to a member in **Settings → Members**. The dialog confirms that the current password stops working immediately and all active sessions of the member are revoked. On confirm, the server generates a 20-character one-time password from the alphabet `abcdefghjkmnpqrstuvwxyz23456789` and shows it once. The member signs in with it and sets a new password from **Settings → Account**. A `member_password_reset` identity audit row is recorded.

### The license gate

Before any screen loads, the app checks `/api/eula`. If the current agreement has no recorded consent, it shows the **License Agreement** screen with **Accept and continue** or **Decline**. Accepting posts the current agreement id (`harnesys-eula-1.0.1`) and stores the acceptance timestamp. In the desktop app, **Decline** exits; in the browser, it shows a locked screen with **Review agreement**. If the Harnesys service does not answer while checking, the app shows **Cannot reach the Harnesys service** with **Retry**. Agreement text and attribution are in [License](/reference/license/).
