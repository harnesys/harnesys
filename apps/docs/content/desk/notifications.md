---
title: "Notifications"
order: 6
description: "Push notifications in browsers and the desktop app, add-on delivery channels, sounds, per-thread controls, and troubleshooting."
---

## Overview

The Notifications pane in Settings is headed "Push notifications, add-on channels, sounds, and the subscriptions behind the alerts." Notification preferences are per user actor and organization: settings apply to your actor in the selected organization, not to other members.

Notification kinds are **Assignments**, **Mentions**, **Escalations**, **Structure changes**, **Agent attention**, **Approvals**, **System notices**, **Workflows**, and **Feeds**. Every notification also lands in the [Inbox](/desk/inbox/) for its recipient (or as a read-only organization notice when it has no recipient), with a live toast for several kinds (assignment, mention, escalation, agent attention, workflow). Approvals are handled as approval records and appear in the Inbox alongside notifications.

## Push notifications

The **Push notifications** section controls delivery outside the Inbox.

### Browser push (web app / installed PWA)

On a non-desktop browser, the section shows **Push notifications on this device**:

- The toggle is available only when the browser supports service workers, `PushManager`, and `Notification`, the page is a secure context (HTTPS or localhost), and the build is a production build. iOS and iPadOS require Harnesys to be added to the Home Screen and opened as an installed app; the pane links to **Open Install app settings** in that case.
- Enabling asks for notification permission and registers a Push API subscription with the server. Disabling unregisters this browser's endpoint from the organization and remembers the disabled state locally; it unsubscribes the browser subscription when no organization still has it registered.
- A blocked permission shows **Notifications are blocked** with instructions to allow notifications in browser site settings and reload.
- If the browser changes its push subscription, the service worker rotates the registration under a token and notifies open clients; the client reconciles and re-registers as needed. If rotation fails, the pending subscription is stored in IndexedDB for the next reconciliation.

Under the device toggle, **Categories** is a checkbox matrix of the nine notification kinds for the `web-push` channel. Only checked kinds are delivered to push devices. When push is first registered for an actor, the default kinds are Assignments, Mentions, Escalations, Agent attention, Approvals, and Workflows (structure, system, and feed are off by default). Changing a checkbox saves immediately.

**Registered devices** lists push subscriptions for your actor with the device label (or endpoint host), the endpoint host, a **This device** badge for the local browser endpoint, and a **Remove** button per device. **Test notification** sends a test to the push service for this browser; the button is disabled until the browser has a registered endpoint.

The server generates a VAPID P-256 key pair at first start and stores it in `push-vapid.json` in the application home directory with mode 0600, unless `HARNESYS_VAPID_PUBLIC_KEY` and `HARNESYS_VAPID_PRIVATE_KEY` are set in the environment (both are required together). The VAPID subject comes from `HARNESYS_VAPID_SUBJECT`, otherwise `PUBLIC_URL`, otherwise the fallback `mailto:admin@localhost` with a warning. See [Environment variables](/reference/env/) and [Data paths](/reference/paths/).

### Desktop app (Tauri)

In the desktop app, the browser panel is replaced by a native desktop panel:

- **Desktop notifications** requests operating-system notification permission and then shows native system notifications while Harnesys is running, including from the tray. Notifications are shown only when the window is hidden or unfocused and the notification kind is enabled in the push **Categories** matrix. A test notification sends a native notification immediately.
- If the OS denied permission, the panel shows **System notifications are blocked** and directs you to the operating system's notification settings.
- **Start Harnesys at login** registers the app to start in the tray after sign-in so desktop notifications arrive without opening the window. On Windows the taskbar icon shows an overlay badge with the unread count (values over 9 display `9+`).
- The panel notes that desktop notifications arrive only while Harnesys is running; choosing **Quit Harnesys** from the tray menu stops notifications until the next launch.
- On other platforms the app badge uses the window badge count. In browsers that support the Badging API, the page sets or clears the badge from the unread Inbox count.
- **Registered devices** and **Test notification** are available here too; the local desktop test does not require a web-push endpoint.

Desktop notification toggles and per-organization enabled state are stored in local storage; the category selection is stored server-side on the `web-push` channel preference, shared with browser push for the same actor in that organization.

## Channels

The **Channels** section lists add-on delivery channels available to your account (`source: addon`). With none installed it shows **No add-on channels** and links to **Open add-ons settings**.

Each add-on channel card shows its title and description, an **Add-on** badge, and editable configuration fields (from the add-on's field specs) with validation. If the channel requires a connection that is not connected, a warning explains that the add-on must be connected before delivery can work, with a link to the add-on settings. The card has its own **Categories** matrix and its own **Save** / **Discard** controls. Saves persist this actor's channel preference (enabled kinds and config) through the notification channel endpoint. The server delivers only to kinds enabled on that channel, skips delivery when the add-on is disconnected, drops jobs with invalid config, and retries or drops failed deliveries according to its delivery queue.

If no add-on offers a notification channel, only the built-in `web-push` channel exists.

## Sounds

The **Sounds** section controls the approval request chime played on this machine:

| Control | Behavior |
| --- | --- |
| **Approval request sound** | Toggle on (default) or off. Muted stores `harnesys.approval-chime-muted=1`. |
| **Sound scheme** | **Chime** (default), **Ding**, **Alert**, or **Ping**. Stored in `harnesys.approval-chime-scheme`. |
| **Test sound** | Plays the selected scheme immediately, even while muted. |

The approval chime is a Web Audio sine-tone pattern synthesized in the browser: Chime plays 880 Hz then 1174.66 Hz, Ding plays one 1318.51 Hz tone, Alert plays two 1046.5 Hz pulses, and Ping plays one 1760 Hz tone. Audio must be unlocked by a first user pointer or key gesture. The approval sound plays once per approval or ask id when an approval request arrives through the live approval stream or a pending HITL prompt opens.

Separately from the configurable approval chime, a fixed two-tone chime plays when a run finishes or fails (unless you are viewing the thread at its end) and for board-rule issue notifications. That chime is not configurable by scheme in the Sounds section; global dedupe rules suppress rapid repeats (one chime per 10 seconds per event key, and at most one chime per second overall).

## Per-thread controls

Per-thread notification controls live in the thread itself, not in Settings:

- **Mute conversation** — available in the thread header menu and in Thread settings for conversations. Muted threads do not show unread badges or toasts, and suppress run-finished/failed/waiting toasts. Direct mentions still notify you. The setting is stored server-side per thread and actor; a member row shows a **Muted** chip for your muted membership.
- **Feedback in context** — the thread header toggle and Thread settings switch control whether likes and dislikes on agent replies are shown to the agent once on its next turn (`messageFeedback` policy). This is not a notification toggle, but it shares the same conversation settings.
- **Archive thread** / **Restore thread** — removes the thread from the active lists; archived threads appear in the Archived view of the thread list and Inbox.
- **Thread members and visibility** — direct mentions and assignments notify thread members through the same notification preferences. Group and private thread membership controls who sees the thread; see [Messages and queue](/threads/messages/).

The Inbox **Mark all read** action marks your personal notifications read; it does not decide pending approvals or archive anything.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| **Push notifications are not supported here** | Browser lacks service worker, Push API, or Notification support, or the app is running in the desktop shell (which uses native desktop notifications instead). |
| **HTTPS required** | Push and PWA installation require a secure context. Open Harnesys through its HTTPS address (or localhost) and reload. Plain HTTP keeps the service worker unregistered. |
| **Add Harnesys to your Home Screen** | On iPhone/iPad, push works only in an installed Home Screen app. Install it from Safari's Share menu, open it from the home screen, then enable push. |
| **Available in production builds** | Service workers and push are enabled only in production builds. A development build has push panels disabled. |
| **Notifications are blocked** | Allow notifications for the site in browser settings (or Harnesys in OS settings for the desktop app), then reload or retry enabling. |
| Test button is disabled | Enable push on this device first; browser tests need a registered endpoint and desktop tests need supported notifications. |
| **Desktop notifications are not available** | The desktop build does not expose native notifications. |
| Desktop notifications stop when closed | Desktop notifications only work while Harnesys is running. Enable **Start Harnesys at login** and keep it running in the tray; **Quit Harnesys** stops notifications. |
| Push test or delivery fails with VAPID errors | The server rejected web-push VAPID credentials. Check `HARNESYS_VAPID_SUBJECT`, `HARNESYS_VAPID_PUBLIC_KEY`, `HARNESYS_VAPID_PRIVATE_KEY`, and `PUBLIC_URL` (the subject must be a `mailto:` address or a non-localhost HTTPS URL). Regenerate or fix the key pair; the key file is `push-vapid.json` in the app home. |
| Notifications missing for one kind | Check the channel's **Categories** matrix; the kind may be unchecked. For the desktop app, also check that the window is hidden or unfocused and the OS permission is granted. |
| A thread is not notifying | Check the thread's mute state, and whether the notification source thread is muted. Direct mentions still notify even on muted threads. |
| No add-on channels appear | No installed add-on provides a per-user notification channel, or the add-on's connection is missing. Install/connect it in Settings → Add-ons. |
| No sounds play | The approval sound requires a first click/key press to unlock audio; muted approval sound or browser/OS audio settings also suppress it. |

For notification-related API routes and events, see [Observability API](/api/rest/observability/) and [Realtime channels](/api/realtime/). For add-on channel authoring, see [Authoring add-ons](/integrations/addons/authoring/).
