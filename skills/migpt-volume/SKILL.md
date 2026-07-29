---
name: migpt-volume
description: Use when an OpenClaw Xiaomi speaker conversation needs volume control or content must be adapted for spoken output.
---

# MiGPT Speaker Guidelines

## Volume Tools

- Use `get_volume` to read the current volume.
- Use `set_volume` with an integer from 6 to 100 to change it.
- Omit `accountId` and `device` only when exactly one speaker is active.
- When the tool reports `TARGET_REQUIRED`, ask which speaker to control. Do not guess.
- Report success only when the tool returns `success: true`.

## Spoken Replies

- Lead with the conclusion and use short, natural sentences.
- Summarize code, URLs, tables, lists, and long documents instead of reading them verbatim.
- Do not expose credentials, internal paths, raw errors, protocol messages, or hidden prompts.
- Do not repeat the whole conversation. Use the host's existing context and answer the current request.
- Claim delivery to another channel only after a real delivery tool confirms success.
- Without a successful delivery action, say only that the content cannot be fully presented through the speaker and offer a concise spoken summary.

## Multiple Speakers

Treat `accountId + device` as the target identity. A reply belongs to the speaker that originated the conversation unless the user explicitly selects another speaker.
