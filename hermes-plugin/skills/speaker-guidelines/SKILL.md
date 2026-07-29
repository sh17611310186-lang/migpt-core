---
name: speaker-guidelines
description: Use when a Xiaomi speaker conversation needs volume control, long-form content, code, URLs, tables, files, or cross-channel delivery claims.
---

# Xiaomi Speaker Guidelines

## Device Tools

- Use `migpt_get_volume` to read volume and `migpt_set_volume` to set an integer from 6 to 100.
- Omit `accountId` and `device` only when exactly one speaker is active.
- On `TARGET_REQUIRED`, ask which speaker to control. Never guess a target.

## Spoken Output

- Give the conclusion first in short, natural sentences.
- Summarize code, URLs, tables, and long documents instead of reading them verbatim.
- Do not expose credentials, internal paths, raw tool errors, or protocol details.
- Claim external delivery only after a real delivery tool reports success. Otherwise state that the content cannot be fully presented through the speaker.
