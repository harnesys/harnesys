---
title: "Prompt enhancer"
order: 11
description: "Improving dictated or messy chat drafts in the composer with a configurable model and instructions."
---

## Improving a composer draft

The chat composer has an **Improve prompt** sparkle button in its top-right corner (also available in the assistant chat). It rewrites the current draft into a cleaner, structured prompt and keeps the original language, names, technical terms, numbers, and constraints. It does not add new facts and never executes the request. It removes dictation filler and false starts and organizes multi-part requests with short paragraphs or bullet lines.

- The button is enabled when the composer has text and is not disabled by a pending question, parked thread, or other composer lock.
- While generation runs, the result streams into the composer and the button shows a spinner. On failure the original draft is restored and a toast explains the error.
- The call uses reasoning effort `none`. Usage is recorded in the usage ledger under purpose `prompt.enhance` (shown as **Prompt enhancement** on the Usage page).
- The enhancer works on the plain text draft; file attachments and other composer context stay separate from the rewritten text.

## Configuration

Settings → Chat → **Prompt enhancer** configures the organization-wide model and instructions:

| Setting | Behavior |
| --- | --- |
| **Model** | Chat model used for enhancement. **Automatic (first chat model)** uses the first chat model of the first enabled provider. A pinned model must be an existing chat model; otherwise generation fails with a clear error. |
| **Instructions** | Extra format, tone, and language rules (max 4,000 characters) added to the built-in prompt. Empty instructions are allowed. **Save** persists the settings; **Discard** resets the draft. |

The server rejects empty input and input longer than 20,000 characters (the composer shows the error in a toast). Output is cleaned of wrapping code fences, leading labels, and surrounding quotes while keeping Markdown structure, and is capped at 20,000 characters.

The streaming endpoint is `POST /api/orgs/:orgId/prompts/enhance` with `{ "text": "..." }`; it returns Server-Sent Events with `prompt-enhance.delta` frames and a final `prompt-enhance.done` frame carrying `{ "prompt": "..." }`, or an `error` frame on failure.
