# MiGPT Core Architecture

## Dependency Direction

```text
OpenClaw adapter ----\
                     -> MiGPT Core -> Xiaomi integration -> MiNA / MIoT
Hermes adapter ------/
Compatibility API ---/
```

Dependencies only point from a host-facing edge toward the core and Xiaomi implementation. Reverse imports are prohibited:

- `src/core` cannot import OpenClaw, Hermes, compatibility, or Python plugin code.
- `src/integrations/xiaomi` cannot import either host adapter.
- `src/adapters/openclaw` and `src/adapters/hermes` cannot import compatibility APIs.
- `src/compatibility/openclaw-v1` may depend on core and Xiaomi integration, but new runtime paths cannot depend on compatibility.

`tests/architecture/package-boundaries.test.ts` enforces the most important restrictions and the public package surface.

## Components

### Core

`src/core` owns normalized configuration, message IDs, polling cursors, device locks, retry policy, speech policy, device sessions and the multi-device Gateway. Its primary outbound port is `MiHostAdapter.deliverInbound()`.

Core does not manage Agent history. It emits a stable `(accountId, deviceId)` identity and leaves memory, compression, tools and approvals to the host.

### Xiaomi Integration

`src/integrations/xiaomi` owns Passport authentication, MiNA conversations and media control, MIoT actions, request signing and HTTP response normalization. `MiServiceClient` is the core-facing facade over this implementation.

### OpenClaw Adapter

`src/adapters/openclaw` maps `channels.migpt` into core accounts, converts inbound messages to OpenClaw contexts, routes replies to their originating device and registers volume tools. `entries/openclaw.ts` is the only OpenClaw plugin registration entry.

### Hermes Adapter

`src/adapters/hermes` implements the versioned NDJSON Worker protocol. `plugins/hermes` implements the Python Gateway platform and starts `dist/entries/hermes-worker.js` over stdio.

### Compatibility

`src/compatibility/openclaw-v1` retains the old process-wide `MiService`, `MiMessage` and `MiSpeaker` singletons for migration. It is not used by either current adapter.

## Public Package Paths

| Package path | Owner |
| --- | --- |
| `migpt-core` | Core |
| `migpt-core/xiaomi` | Xiaomi integration |
| `migpt-core/openclaw` | OpenClaw adapter |
| `migpt-core/hermes` | Hermes protocol and Worker runner |
| `migpt-core/compatibility` | Legacy compatibility |

Adding a host adapter should require a new directory under `src/adapters` and a new explicit package subpath. It must communicate with Xiaomi devices through core contracts instead of importing Xiaomi protocol modules directly.
