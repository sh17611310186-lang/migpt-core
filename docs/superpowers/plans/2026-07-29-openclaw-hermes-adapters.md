# OpenClaw and Hermes Adapters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor MiGPT into an instance-safe Xiaomi speaker core and ship native OpenClaw and Hermes adapters from one repository and package.

**Architecture:** TypeScript owns Xiaomi authentication, polling, deduplication, device sessions, playback queues, and cross-process ownership. OpenClaw calls the core in-process; a Hermes Python platform plugin controls the same core through a versioned NDJSON Node worker over stdio, while Hermes owns conversation history, skills, commands, and authorization.

**Tech Stack:** TypeScript ESM, Node.js 18+, tsup, Vitest, Python 3.10+ standard library, Hermes Agent plugin API, OpenClaw plugin SDK.

---

## File Map

Create these focused files:

- `src/core/types.ts`: host-neutral configuration, message, status, logger, and dependency contracts.
- `src/core/config.ts`: defaults, validation, account/device normalization, and secret redaction.
- `src/core/speech.ts`: ephemeral speaker prompt, TTS cleanup, and natural text chunking.
- `src/core/retry.ts`: abort-aware exponential backoff.
- `src/core/message-poller.ts`: stable IDs, initial cursor, ordered polling, and deduplication.
- `src/core/device-lock.ts`: atomic cross-process ownership lock with stale PID recovery.
- `src/core/service-client.ts`: instance-scoped MiNA/MIoT initialization and device operations.
- `src/core/device-session.ts`: one account/device lifecycle, poll loop, and serialized playback.
- `src/core/gateway.ts`: multi-device session registry and host event delivery.
- `src/adapters/openclaw/manager.ts`: OpenClaw account/device runtime registry.
- `src/adapters/openclaw/inbound.ts`: OpenClaw inbound context mapping and reply delivery.
- `src/adapters/openclaw/channel.ts`: Channel metadata, configuration hooks, gateway lifecycle, and status.
- `src/adapters/openclaw/outbound.ts`: proactive OpenClaw delivery through the runtime registry.
- `src/hermes/protocol.ts`: versioned Worker request, response, and event schemas.
- `src/hermes/worker-runtime.ts`: testable protocol dispatcher around `MiGateway`.
- `src/hermes/worker.ts`: stdin/stdout executable entry point.
- `hermes-plugin/plugin.yaml`: Hermes plugin manifest.
- `hermes-plugin/__init__.py`: platform, tools, skill, and command registration.
- `hermes-plugin/adapter.py`: `BasePlatformAdapter` implementation.
- `hermes-plugin/protocol.py`: asynchronous Node Worker client.
- `hermes-plugin/skills/speaker-guidelines/SKILL.md`: on-demand device guidance.
- `hermes-plugin/tests/test_protocol.py`: Python Worker-client tests.
- `hermes-plugin/tests/test_adapter.py`: event and tool target tests with Hermes stubs.
- `tests/core/*.test.ts`: TypeScript core tests.
- `tests/openclaw/*.test.ts`: OpenClaw mapping and registry tests.
- `tests/hermes/*.test.ts`: Worker protocol tests.

Modify these existing files:

- `package.json`, `package-lock.json`: test scripts, Vitest dependency, package contents, and keywords.
- `tsconfig.json`, `tsup.config.ts`: test exclusions and executable Worker build entry.
- `src/mi/common.ts`, `src/mi/account.ts`, `src/mi/mina.ts`, `src/mi/miot.ts`: account-scoped cache and secret-safe logging.
- `src/utils/io.ts`: explicit data directory and mode-safe writes.
- `src/config.ts`: preserve OpenClaw config helpers while mapping every inherited field correctly.
- `src/service.ts`, `src/message.ts`, `src/speaker.ts`: deprecated single-device compatibility facades backed by instance classes.
- `src/channel.ts`, `src/outbound.ts`, `src/onboarding.ts`: compatibility re-exports or adapter delegation.
- `src/runtime.ts`: retain only OpenClaw runtime storage.
- `src/openclaw-plugin-sdk.d.ts`: narrow declarations needed by the migrated adapter and registered tools.
- `skills/migpt-volume/index.ts`, `skills/migpt-volume/SKILL.md`: use the shared runtime registry and explicit device targeting.
- `index.ts`: register the OpenClaw adapter and export the host-neutral API.
- `openclaw.plugin.json`: schema and descriptions for the preserved OpenClaw surface.
- `README.md`, `.gitignore`: dual-host setup, validation commands, generated files, locks, and credential caches.

## Task 1: Establish the Test and Packaging Baseline

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `tsconfig.json`
- Modify: `tsup.config.ts`
- Create: `tests/smoke/package.test.ts`

- [ ] **Step 1: Add the failing package contract test**

```ts
import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json';

describe('package surface', () => {
  it('ships both host adapters', () => {
    expect(packageJson.files).toEqual(expect.arrayContaining(['dist', 'hermes-plugin', 'skills']));
    expect(packageJson.scripts).toMatchObject({
      test: 'vitest run',
      'test:python': 'python3 -m unittest discover -s hermes-plugin/tests -v',
    });
  });
});
```

- [ ] **Step 2: Install Vitest and verify the test fails**

Run: `npm install --save-dev vitest`

Run: `npx vitest run tests/smoke/package.test.ts`

Expected: FAIL because `hermes-plugin` and test scripts are absent.

- [ ] **Step 3: Add test scripts and package entries**

Update `package.json` scripts and files to include:

```json
{
  "scripts": {
    "build": "tsup",
    "dev": "tsup --watch",
    "test": "vitest run",
    "test:python": "python3 -m unittest discover -s hermes-plugin/tests -v",
    "check": "npm run test && npm run test:python && npm run build"
  },
  "files": [
    "dist",
    "src",
    "index.ts",
    "skills",
    "hermes-plugin",
    "openclaw.plugin.json",
    "tsconfig.json"
  ]
}
```

Exclude `tests` from declaration compilation in `tsconfig.json`. Keep the existing ESM, strictness, and ES2022 settings. Keep `src/**/*.ts` in tsup entries so non-bundled local imports remain present in `dist`.

- [ ] **Step 4: Run the baseline checks**

Run: `npx vitest run tests/smoke/package.test.ts && npm run build`

Expected: one passing Vitest test and a successful tsup build.

- [ ] **Step 5: Commit the baseline**

```bash
git add package.json package-lock.json tsconfig.json tsup.config.ts tests/smoke/package.test.ts
git commit -m "Add dual-adapter test baseline"
```

## Task 2: Add Host-Neutral Configuration and Speech Policy

**Files:**
- Create: `src/core/types.ts`
- Create: `src/core/config.ts`
- Create: `src/core/speech.ts`
- Create: `src/core/retry.ts`
- Create: `tests/core/config.test.ts`
- Create: `tests/core/speech.test.ts`
- Create: `tests/core/retry.test.ts`
- Modify: `src/config.ts`

- [ ] **Step 1: Write failing configuration and speech tests**

```ts
import { describe, expect, it } from 'vitest';
import { normalizeAccount, validateAccount } from '../../src/core/config.js';

describe('normalizeAccount', () => {
  it('inherits all global behavior without exposing host config', () => {
    const result = normalizeAccount('kitchen', {
      userId: '123', password: 'secret', devices: ['厨房音箱'],
      heartbeat: 1500, systemPrompt: '只说结论', acknowledgeOnReceive: true,
    }, { devices: ['厨房音箱'], receiveMessage: '收到' });
    expect(result.heartbeat).toBe(1500);
    expect(result.systemPrompt).toBe('只说结论');
    expect(result.receiveMessage).toBe('收到');
    expect(validateAccount(result)).toEqual([]);
  });
});
```

```ts
import { describe, expect, it } from 'vitest';
import { buildSpeakerPrompt, chunkSpeech, sanitizeSpeech } from '../../src/core/speech.js';

describe('speech policy', () => {
  it('never invents cross-channel delivery', () => {
    expect(buildSpeakerPrompt('厨房音箱')).not.toMatch(/已发送到|邮箱|微信/);
  });

  it('removes code and raw URLs and splits at punctuation', () => {
    const text = sanitizeSpeech('结果如下：```ts\nconst x = 1\n``` https://example.com 继续说明。');
    expect(text).not.toContain('const x');
    expect(text).not.toContain('https://');
    expect(chunkSpeech('第一句话。第二句话。', 6)).toEqual(['第一句话。', '第二句话。']);
  });
});
```

- [ ] **Step 2: Run tests and verify missing-module failures**

Run: `npx vitest run tests/core/config.test.ts tests/core/speech.test.ts tests/core/retry.test.ts`

Expected: FAIL because the new core modules do not exist.

- [ ] **Step 3: Implement the core contracts and defaults**

Define these exact public shapes in `src/core/types.ts`:

```ts
export type SpeakerControl = 'mina' | 'miot';

export interface MiAccountConfig {
  accountId: string;
  name?: string;
  enabled: boolean;
  userId?: string;
  password?: string;
  passToken?: string;
  devices: string[];
  speakerControl: SpeakerControl;
  heartbeat: number;
  timeout: number;
  streaming: boolean;
  textChunkLimit: number;
  volume?: number;
  debug: boolean;
  systemPrompt?: string;
  announceOnStart: boolean;
  startupMessage: string;
  acknowledgeOnReceive: boolean;
  receiveMessage: string;
}

export interface MiInboundMessage {
  id: string;
  accountId: string;
  deviceId: string;
  deviceName: string;
  text: string;
  timestamp: number;
}

export interface MiHostAdapter {
  deliverInbound(message: MiInboundMessage): Promise<void>;
}
```

Implement `normalizeAccount()`, numeric bounds, credential validation, and `redactSecrets()` without importing either host SDK. Update `resolveMiAccount()` so account-level settings inherit all global fields, including prompts and acknowledgement settings.

- [ ] **Step 4: Implement speech and abort-aware retry helpers**

`sanitizeSpeech()` removes fenced code, Markdown link targets, raw URLs, heading/list markers, and repeated whitespace. `chunkSpeech()` prefers newline, Chinese/English sentence punctuation, then spaces, then a hard Unicode code-point split. `buildSpeakerPrompt()` states that unperformed delivery must never be claimed.

`retryDelay(attempt, baseMs, maxMs, random)` returns bounded exponential delay with 0.8-1.2 jitter. `abortableDelay(ms, signal)` rejects with an `AbortError` immediately on cancellation and removes its listener after settling.

- [ ] **Step 5: Run focused tests**

Run: `npx vitest run tests/core/config.test.ts tests/core/speech.test.ts tests/core/retry.test.ts`

Expected: all tests pass.

- [ ] **Step 6: Commit host-neutral policy**

```bash
git add src/core src/config.ts tests/core
git commit -m "Add host-neutral MiGPT policies"
```

## Task 3: Make Xiaomi Services Instance-Safe and Secret-Safe

**Files:**
- Create: `src/core/service-client.ts`
- Create: `tests/core/service-client.test.ts`
- Modify: `src/service.ts`
- Modify: `src/speaker.ts`
- Modify: `src/mi/common.ts`
- Modify: `src/mi/account.ts`
- Modify: `src/mi/mina.ts`
- Modify: `src/mi/miot.ts`
- Modify: `src/utils/io.ts`

- [ ] **Step 1: Write failing service isolation tests**

Use injected factories rather than network calls:

```ts
it('initializes two devices without sharing state', async () => {
  const created: string[] = [];
  const factory = async (service: 'mina' | 'miot', deviceId: string) => {
    created.push(`${service}:${deviceId}`);
    return service === 'mina' ? fakeMina(deviceId) : fakeMiot(deviceId);
  };
  const kitchen = new MiServiceClient(factory);
  const bedroom = new MiServiceClient(factory);
  await kitchen.init(account('厨房音箱'), '厨房音箱');
  await bedroom.init(account('卧室音箱'), '卧室音箱');
  expect(kitchen.deviceId).toBe('厨房音箱');
  expect(bedroom.deviceId).toBe('卧室音箱');
  expect(created).toContain('mina:厨房音箱');
  expect(created).toContain('mina:卧室音箱');
});
```

Add a log-capture test that passes sentinel credential strings and asserts they never occur in output.

- [ ] **Step 2: Run the tests and verify failure**

Run: `npx vitest run tests/core/service-client.test.ts`

Expected: FAIL because `MiServiceClient` and injected factory contracts are absent.

- [ ] **Step 3: Implement `MiServiceClient`**

Export a class with instance fields `mina`, `miot`, `deviceId`, `speakerControl`, and an idempotent initialization promise. Its methods are `init`, `listDevices`, `playText`, `playAudio`, `getVolume`, `setVolume`, `pause`, and `stop`. Validate volume as an integer from 6 through 100 and allow URL playback only for `http:` and `https:` URLs.

Keep `MiService` and `MiSpeaker` as deprecated single-device compatibility facades in existing files; adapters must import `MiServiceClient` instead.

- [ ] **Step 4: Scope account caches and remove secret logs**

Change `getMiService()` to require an internal `cacheKey` and read `.mi-<sha256-prefix>.json` under the configured MiGPT data directory. `readJSON()` and `writeJSON()` accept an explicit base directory; writes use mode `0o600` and directories use `0o700`.

Remove full response, cookie, userId, passToken prefix, serviceToken, `ssecurity`, nonce, and request-body logging from authentication and MiNA/MIoT code. Debug logs may include service name, device name, response code, and boolean capability flags only.

- [ ] **Step 5: Run service and build checks**

Run: `npx vitest run tests/core/service-client.test.ts && npm run build`

Expected: tests pass and TypeScript builds without unused or implicit-any errors.

- [ ] **Step 6: Commit instance-safe Xiaomi services**

```bash
git add src/core/service-client.ts src/service.ts src/speaker.ts src/mi src/utils/io.ts tests/core/service-client.test.ts
git commit -m "Make Xiaomi services instance safe"
```

## Task 4: Add Polling, Device Sessions, Playback Queues, and Ownership Locks

**Files:**
- Create: `src/core/message-poller.ts`
- Create: `src/core/device-lock.ts`
- Create: `src/core/device-session.ts`
- Create: `src/core/gateway.ts`
- Create: `tests/core/message-poller.test.ts`
- Create: `tests/core/device-lock.test.ts`
- Create: `tests/core/device-session.test.ts`
- Modify: `src/message.ts`
- Modify: `.gitignore`

- [ ] **Step 1: Write failing poller and session tests**

```ts
it('establishes an initial cursor and returns later messages oldest first', async () => {
  const source = conversationSource([
    [{ query: '历史', time: 10 }],
    [{ query: '新二', time: 30 }, { query: '新一', time: 20 }],
  ]);
  const poller = new MiMessagePoller('main', '厨房', source);
  expect(await poller.poll()).toEqual([]);
  expect((await poller.poll()).map((message) => message.text)).toEqual(['新一', '新二']);
});

it('serializes playback per device', async () => {
  const order: string[] = [];
  const session = fakeSessionWithPlayback(order);
  await Promise.all([session.playText('一'), session.playText('二')]);
  expect(order).toEqual(['start:一', 'end:一', 'start:二', 'end:二']);
});
```

Add lock tests using a temporary directory: acquisition succeeds once, a live-owner conflict fails with `DEVICE_IN_USE`, release removes the lock, and a lock containing a nonexistent PID is recovered.

- [ ] **Step 2: Run tests and verify missing-module failures**

Run: `npx vitest run tests/core/message-poller.test.ts tests/core/device-lock.test.ts tests/core/device-session.test.ts`

Expected: FAIL because poller, lock, and session modules do not exist.

- [ ] **Step 3: Implement stable polling**

`MiMessagePoller` depends on a conversation-source interface, never on a global service. Construct IDs as SHA-256 over `accountId`, `deviceId`, timestamp, and normalized query. Maintain a bounded set of the latest 512 IDs. The first successful poll establishes a cursor and emits nothing; later polls sort ascending and return each unseen user query once.

- [ ] **Step 4: Implement atomic ownership and device sessions**

Acquire `<dataDir>/locks/<sha256(accountId:deviceId)>.lock` with `fs.open(lockPath, 'wx', 0o600)`. Store `{ host, pid, startedAt, accountId, deviceId }`. Reclaim only when `process.kill(pid, 0)` reports `ESRCH`; fail closed on permission errors.

`MiDeviceSession.start()` acquires the lock, initializes its service, optionally announces startup, establishes the poll cursor, and enters an abort-aware loop. Each inbound message optionally plays the acknowledgement before calling the host adapter. Playback uses a promise tail so one device is serialized while different sessions remain concurrent.

- [ ] **Step 5: Implement `MiGateway` and compatibility facade**

`MiGateway.startAccount()` creates one session per configured device, keyed by `accountId:deviceId`. `getDevice()`, `listStatus()`, `playText()`, `playAudio()`, `getVolume()`, `setVolume()`, and `stop()` reject unknown or ambiguous targets with stable error codes. Update `src/message.ts` to export `MiMessagePoller` plus the deprecated legacy singleton.

- [ ] **Step 6: Run core concurrency tests**

Run: `npx vitest run tests/core && npm run build`

Expected: core tests pass and build succeeds.

- [ ] **Step 7: Commit the device runtime**

```bash
git add src/core src/message.ts tests/core .gitignore
git commit -m "Add isolated MiGPT device sessions"
```

## Task 5: Migrate the OpenClaw Adapter Without Breaking Configuration

**Files:**
- Create: `src/adapters/openclaw/manager.ts`
- Create: `src/adapters/openclaw/inbound.ts`
- Create: `src/adapters/openclaw/channel.ts`
- Create: `src/adapters/openclaw/outbound.ts`
- Create: `tests/openclaw/config.test.ts`
- Create: `tests/openclaw/inbound.test.ts`
- Create: `tests/openclaw/manager.test.ts`
- Modify: `src/channel.ts`
- Modify: `src/outbound.ts`
- Modify: `src/onboarding.ts`
- Modify: `src/runtime.ts`
- Modify: `skills/migpt-volume/index.ts`
- Modify: `index.ts`

- [ ] **Step 1: Write failing compatibility and inbound tests**

```ts
it('keeps the legacy channel id and account config path', () => {
  expect(miGPTPlugin.id).toBe('migpt');
  expect(miGPTPlugin.reload).toEqual({ configPrefixes: ['channels.migpt'] });
});

it('uses a stable device session and a truthful ephemeral prompt', async () => {
  const mapped = buildOpenClawInbound(message('main', '厨房音箱', '今天天气？'));
  expect(mapped.SessionKey).toBe('main:厨房音箱');
  expect(mapped.MessageSid).toMatch(/^migpt:/);
  expect(mapped.BodyForAgent).not.toMatch(/已发送到|邮箱|微信/);
});
```

Add a manager test that starts kitchen and bedroom fake handles and verifies outbound target resolution never crosses devices.

- [ ] **Step 2: Run tests and verify failure**

Run: `npx vitest run tests/openclaw`

Expected: FAIL because the new adapter modules do not exist.

- [ ] **Step 3: Implement the OpenClaw runtime manager and inbound mapper**

The manager owns `Map<accountId, MiGateway>` and exposes `startAccount`, `stopAccount`, `resolveDevice`, and status snapshots. The inbound mapper creates the same OpenClaw envelope fields as the current plugin but uses the stable core message ID and `buildSpeakerPrompt()`. It must not append historical conversation data.

- [ ] **Step 4: Move Channel lifecycle and outbound delivery**

Move the existing metadata, setup, config, and status hooks into `src/adapters/openclaw/channel.ts`. Replace the polling body with manager startup and a `MiHostAdapter` callback that records activity, finalizes context, dispatches the reply, and awaits playback. Implement outbound text/media through the manager; lazy initialization is allowed only when the account is configured and ownership can be acquired.

Keep `src/channel.ts` and `src/outbound.ts` as re-exports so current imports continue working. Change onboarding device discovery to a temporary `MiServiceClient`, not the deprecated singleton.

- [ ] **Step 5: Register device-aware OpenClaw volume tools**

Tool schemas accept optional `device` and `accountId`. A single active target may default; multiple active devices require an explicit device. Register the tools from `index.ts` after setting the OpenClaw runtime.

- [ ] **Step 6: Run OpenClaw and core tests**

Run: `npx vitest run tests/openclaw tests/core && npm run build`

Expected: all tests pass and the public plugin entry builds.

- [ ] **Step 7: Commit the OpenClaw migration**

```bash
git add src/adapters src/channel.ts src/outbound.ts src/onboarding.ts src/runtime.ts skills/migpt-volume/index.ts index.ts tests/openclaw
git commit -m "Migrate OpenClaw to shared MiGPT core"
```

## Task 6: Implement the Versioned Hermes Worker Protocol

**Files:**
- Create: `src/hermes/protocol.ts`
- Create: `src/hermes/worker-runtime.ts`
- Create: `src/hermes/worker.ts`
- Create: `tests/hermes/protocol.test.ts`
- Create: `tests/hermes/worker-runtime.test.ts`
- Modify: `tsup.config.ts`
- Modify: `package.json`

- [ ] **Step 1: Write failing protocol tests**

```ts
it('rejects unsupported protocol versions', async () => {
  const runtime = new HermesWorkerRuntime(fakeGateway());
  const response = await runtime.handle({ version: 2, type: 'get_status', requestId: 'r1' });
  expect(response).toMatchObject({
    version: 1,
    type: 'error',
    requestId: 'r1',
    error: { code: 'UNSUPPORTED_VERSION', retryable: false },
  });
});

it('correlates device commands and inbound events', async () => {
  const runtime = new HermesWorkerRuntime(fakeGateway());
  await expect(runtime.handle({
    version: 1,
    type: 'play_text',
    requestId: 'r2',
    accountId: 'main',
    deviceId: '厨房',
    text: '你好',
  }))
    .resolves.toMatchObject({ type: 'response', requestId: 'r2' });
});
```

- [ ] **Step 2: Run tests and verify failure**

Run: `npx vitest run tests/hermes/protocol.test.ts tests/hermes/worker-runtime.test.ts`

Expected: FAIL because Hermes protocol modules are absent.

- [ ] **Step 3: Define and validate protocol version 1**

Use discriminated unions for `initialize`, `start`, `play_text`, `play_audio`, `get_volume`, `set_volume`, `get_status`, and `shutdown`. Define `ready`, `inbound_message`, `status_changed`, `response`, and `error` output messages. Validation rejects missing IDs, invalid volume, unknown commands, and secrets in error details.

- [ ] **Step 4: Implement the testable runtime and executable**

`HermesWorkerRuntime.handle()` dispatches commands to a `MiGateway` dependency. `src/hermes/worker.ts` reads lines with `node:readline`, parses one JSON object per line, writes protocol output only to stdout, and routes logs to stderr. It handles `SIGINT`, `SIGTERM`, EOF, malformed JSON, and shutdown idempotently.

- [ ] **Step 5: Add a stable Worker build path**

Configure tsup to emit an executable entry at `dist/hermes-worker.js` while continuing to emit public source modules and declarations. Add a package `bin` entry named `migpt-hermes-worker` and preserve Node 18 compatibility.

- [ ] **Step 6: Run Worker tests and a pipe smoke test**

Run: `npx vitest run tests/hermes && npm run build`

Run: `node dist/hermes-worker.js < /dev/null`

Expected: tests pass; Worker exits cleanly on EOF without writing non-JSON data to stdout.

- [ ] **Step 7: Commit the Worker**

```bash
git add src/hermes tests/hermes tsup.config.ts package.json
git commit -m "Add Hermes MiGPT worker protocol"
```

## Task 7: Add the Native Hermes Platform Plugin, Tools, and Skill

**Files:**
- Create: `hermes-plugin/plugin.yaml`
- Create: `hermes-plugin/__init__.py`
- Create: `hermes-plugin/adapter.py`
- Create: `hermes-plugin/protocol.py`
- Create: `hermes-plugin/skills/speaker-guidelines/SKILL.md`
- Create: `hermes-plugin/tests/test_protocol.py`
- Create: `hermes-plugin/tests/test_adapter.py`

- [ ] **Step 1: Write failing Python protocol tests**

```py
class ProtocolClientTest(unittest.IsolatedAsyncioTestCase):
    async def test_correlates_response_and_preserves_events(self):
        process = FakeProcess()
        client = WorkerClient(process_factory=lambda: process, worker_path='worker.js')
        await client.start()
        pending = asyncio.create_task(client.request('get_status', {}))
        await process.emit({'version': 1, 'type': 'response', 'requestId': process.last_request_id, 'result': []})
        self.assertEqual(await pending, [])

    async def test_fails_pending_requests_on_exit(self):
        process = FakeProcess()
        client = WorkerClient(process_factory=lambda: process, worker_path='worker.js')
        await client.start()
        pending = asyncio.create_task(client.request('get_status', {}))
        await process.exit(1)
        with self.assertRaises(WorkerExitedError):
            await pending
```

- [ ] **Step 2: Run Python tests and verify failure**

Run: `python3 -m unittest discover -s hermes-plugin/tests -v`

Expected: FAIL because plugin modules do not exist.

- [ ] **Step 3: Implement the asynchronous Worker client**

Use `asyncio.create_subprocess_exec(self.node_binary, str(self.worker_path), stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)`, a background stdout reader, a bounded stderr logger, UUID request IDs, per-request timeouts, event callbacks, and idempotent shutdown. Resolve Worker path in this order: platform config `worker_path`, `MIGPT_WORKER_PATH`, then `Path(__file__).resolve().parent.parent / 'dist' / 'hermes-worker.js'`; reject paths that do not exist.

- [ ] **Step 4: Implement `MiGPTAdapter`**

Subclass `BasePlatformAdapter`. `connect()` starts the Worker, sends `initialize` and `start`, then marks the adapter connected. Convert each `inbound_message` into a `SessionSource`/`MessageEvent` with platform `migpt`, private chat type, stable account/device chat ID, and an ephemeral `channel_prompt`. Call `await self.handle_message(event)`. `send(chat_id, text)` parses the stable target and sends `play_text`; `disconnect()` sends shutdown and terminates only after a bounded wait.

- [ ] **Step 5: Register Hermes platform, tools, command, and skill**

`plugin.yaml` declares `name: migpt`, version `1.0.0`, and a description without secrets. In `register(ctx)`, register the platform with this concrete call, then register `migpt_set_volume` and `migpt_get_volume` handlers that return JSON strings, register `speaker-guidelines`, and register `/migpt-status`:

```py
ctx.register_platform(
    name='migpt',
    label='小米音箱',
    adapter_factory=lambda config: MiGPTAdapter(config),
    check_fn=lambda: WorkerClient.resolve_worker_path() is not None,
    emoji='🔊',
)
```

With one device the tool target defaults; with multiple devices it returns `TARGET_REQUIRED` unless `device` is supplied.

- [ ] **Step 6: Run Python and TypeScript protocol tests**

Run: `npm run test:python && npx vitest run tests/hermes`

Expected: all Hermes tests pass without a real Hermes or Xiaomi installation.

- [ ] **Step 7: Commit the Hermes plugin**

```bash
git add hermes-plugin
git commit -m "Add native Hermes MiGPT plugin"
```

## Task 8: Complete Compatibility, Documentation, and Package Metadata

**Files:**
- Modify: `index.ts`
- Modify: `src/types.ts`
- Modify: `src/openclaw-plugin-sdk.d.ts`
- Modify: `skills/migpt-volume/SKILL.md`
- Modify: `openclaw.plugin.json`
- Modify: `package.json`
- Modify: `README.md`
- Modify: `.gitignore`
- Modify: `tests/smoke/package.test.ts`

- [ ] **Step 1: Extend the package contract test**

After `npm pack --json`, inspect the JSON file list and assert it contains:

```ts
expect(files).toEqual(expect.arrayContaining([
  'dist/index.js',
  'dist/hermes-worker.js',
  'hermes-plugin/plugin.yaml',
  'hermes-plugin/adapter.py',
  'hermes-plugin/skills/speaker-guidelines/SKILL.md',
  'skills/migpt-volume/SKILL.md',
  'openclaw.plugin.json',
]));
```

- [ ] **Step 2: Run the package test and verify it fails before metadata updates**

Run: `npm pack --json && npx vitest run tests/smoke/package.test.ts`

Expected: FAIL for any missing Worker, Hermes plugin, or compatibility export.

- [ ] **Step 3: Finish public exports and plugin metadata**

Export `MiGateway`, `MiDeviceSession`, `MiServiceClient`, core config types, speech helpers, and existing compatibility names from `index.ts`. Update OpenClaw declarations only for APIs actually invoked. Ensure `openclaw.plugin.json` defaults match runtime defaults and describes both password and passToken accurately.

- [ ] **Step 4: Write dual-host documentation**

README sections must include architecture summary, OpenClaw install/config, Hermes plugin install/enable/config, Worker path resolution, one-device-one-host rule, skills/tools, multi-device target syntax, security/cache paths, migration behavior, development commands, and test commands. Examples use placeholders only.

Update `.gitignore` for `.migpt/`, generated package archives, Python caches, coverage, and Hermes Worker artifacts while preserving the committed plugin source.

- [ ] **Step 5: Run package and documentation checks**

Run: `npm run check && npm pack --json`

Expected: all tests/build pass and package JSON lists both adapters and both skills.

- [ ] **Step 6: Commit docs and packaging**

```bash
git add index.ts src/types.ts src/openclaw-plugin-sdk.d.ts skills openclaw.plugin.json package.json README.md .gitignore tests/smoke/package.test.ts
git commit -m "Document and package both MiGPT adapters"
```

## Task 9: Security Audit and End-to-End Verification

**Files:**
- Modify: files identified by focused audit only
- Create: `tests/security/redaction.test.ts`
- Create: `tests/integration/dual-device.test.ts`

- [ ] **Step 1: Add redaction and dual-device integration tests**

```ts
it('never emits configured secrets through logs or worker errors', async () => {
  const secrets = ['password-sentinel', 'passtoken-sentinel', 'service-token-sentinel'];
  const output = await runFailureScenario(secrets);
  for (const secret of secrets) expect(output).not.toContain(secret);
});

it('routes simultaneous conversations to their originating speakers', async () => {
  const harness = dualDeviceHarness(['厨房', '卧室']);
  await harness.receive('厨房', '打开厨房会话');
  await harness.receive('卧室', '打开卧室会话');
  expect(harness.playedBy('厨房')).toEqual(['厨房回复']);
  expect(harness.playedBy('卧室')).toEqual(['卧室回复']);
});
```

- [ ] **Step 2: Audit dangerous logs and global mutable state**

Run: `rg -n "console\.(log|debug|error)|password|passToken|serviceToken|ssecurity|new _Mi|export const Mi(Service|Message|Speaker)" src hermes-plugin`

Expected: every credential occurrence is a type/input/redaction path; compatibility singleton occurrences are isolated to deprecated facades; no adapter imports those facades.

- [ ] **Step 3: Run the full verification matrix**

Run: `npm run test`

Expected: all Vitest suites pass.

Run: `npm run test:python`

Expected: all Python unittest suites pass.

Run: `npm run build`

Expected: tsup emits ESM JavaScript, declarations, maps, and `dist/hermes-worker.js`.

Run: `npm pack --json`

Expected: package succeeds and contains both adapters without `.migpt`, credentials, tests, or Python cache files.

- [ ] **Step 4: Inspect the final change set**

Run: `git diff --check && git status --short && git log --oneline -10`

Expected: no whitespace errors; only intentional source/docs changes remain; task commits appear in order.

- [ ] **Step 5: Commit final hardening fixes**

```bash
git add tests/security tests/integration src hermes-plugin README.md package.json package-lock.json
git commit -m "Harden and verify dual MiGPT adapters"
```

Do not create an empty final commit when the audit requires no code changes.
