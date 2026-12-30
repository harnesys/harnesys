Connect a Google account in the connections section.

The poller syncs new mail with the Gmail history API using a `historyId` watermark per account. When Gmail expires the watermark it falls back to a full search with the configured query and resets the watermark. On the first sync of an account only the watermark is stored — existing mail stays silent.

Trigger instances match messages with the Gmail search query and required labels server-side; exclude terms are checked in the add-on.

Add-on settings control the shared mail poller: `poll_sec` sets the interval between checks (30–3600 seconds, default 60), and `poll_disabled` pauses polling without removing triggers. The historyId watermark is kept while paused, so mail is picked up from the last seen point after resuming.

Add-on settings also hold the agent access blocklist: `blocked_accounts` (multi-select of bound accounts), `blocked_labels` (multi-select of Gmail labels grouped by account, loaded live through the `labels` route), `blocked_senders` (tags: addresses or domains) and `blocked_terms` (tags: words or phrases). Blocked accounts are denied on every tool call and skipped by the poller; blocked labels, senders and terms are hidden from search results and deny `read_message`, `read_thread` and `save_attachment` with `permission_denied`. The poller applies the same filters before firing triggers, so blocked mail never reaches agents through `gmail.message` either.

Agents manage the trigger through the core `automations` pack. Its actions: `status` returns the filters, per-account `historyId` watermark, pending messages and fire counters; `reset_watermark` drops the history watermark (all bound accounts or one) so the next poll re-baselines to the current historyId without replaying mail.

The pack keeps the standalone tools (`search_messages`, `read_message`, `read_thread`, `send_message`, `save_attachment`, `delete_message`) and adds the REST-like `message` tool: one flat `action` schema with `search`, `read`, `read_thread`, `send`, `delete` and `save_attachment`, forwarding to the same handlers and access filters. Per-action operations mark the read actions as reads; per-action policies use `tool:gmail_message:<action>`.

`delete_message` (and `message` action `delete`) moves a message to Trash by default; `permanent: true` skips Trash and deletes immediately and irreversibly. Both require the `gmail-modify` Google scope and check the access filters before mutating, so blocked messages cannot be deleted.
