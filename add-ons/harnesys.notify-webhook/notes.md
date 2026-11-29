Outbound notification channel: a trigger instance targeted at the `webhook` channel POSTs JSON `{title, text, fields, event, instanceId}` to the recipient URL with `content-type: application/json`. Non-2xx responses throw, so the fire outcome is `failed` and the journal carries the reason.

Unsigned v1: the unique unguessable URL is the documented protection — treat it like a secret and rotate it if it leaks. HMAC signing is a follow-up once per-instance secret config plumbing exists. The add-on stores nothing: no tables, no migrations.
