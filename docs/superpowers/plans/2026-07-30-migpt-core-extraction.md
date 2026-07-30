# MiGPT Core Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create an independent `migpt-core` project whose root API is host-neutral and whose OpenClaw and Hermes integrations are explicit optional adapters.

**Architecture:** Keep one ESM npm package with ports-and-adapters boundaries. Move Xiaomi protocol code behind `src/integrations/xiaomi`, move host code under `src/adapters`, isolate legacy singletons under `src/compatibility`, and publish stable subpath exports for each surface.

**Tech Stack:** TypeScript ESM, Node.js 18+, tsup, Vitest, Python 3 unittest, Hermes Python plugin API, OpenClaw plugin SDK types.

---

### Task 1: Bootstrap the Independent Repository

**Files:**
- Create repository: `/Users/gg-bang/Documents/workspace/shihang/migpt-core`
- Reuse local dependencies: `/Users/gg-bang/Documents/workspace/shihang/migpt-core/node_modules`

- [ ] **Step 1: Clone the complete local history without shared Git objects**

```bash
git clone --no-hardlinks --branch main \
  /Users/gg-bang/Documents/workspace/shihang/migpt-claw \
  /Users/gg-bang/Documents/workspace/shihang/migpt-core
```

Expected: a new repository on `main` containing the approved design and this plan.

- [ ] **Step 2: Remove the source-project remote**

```bash
git -C /Users/gg-bang/Documents/workspace/shihang/migpt-core remote remove origin
git -C /Users/gg-bang/Documents/workspace/shihang/migpt-core remote -v
```

Expected: the second command prints no remotes.

- [ ] **Step 3: Reuse the already installed local dependency tree without networking**

```bash
ln -s /Users/gg-bang/Documents/workspace/shihang/migpt-claw/node_modules \
  /Users/gg-bang/Documents/workspace/shihang/migpt-core/node_modules
```

Expected: the ignored `node_modules` path resolves locally and no dependency download occurs.

- [ ] **Step 4: Verify repository provenance and baseline**

```bash
git -C /Users/gg-bang/Documents/workspace/shihang/migpt-core branch --show-current
npm run check
```

Expected: branch `main`; existing TypeScript, Python, and build checks pass before restructuring.

### Task 2: Add Failing Architecture Contracts

**Files:**
- Create: `tests/architecture/package-boundaries.test.ts`

- [ ] **Step 1: Write the package and import-boundary tests**

```ts
import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json';

const root = fileURLToPath(new URL('../..', import.meta.url));

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [path];
  }));
  return nested.flat().filter((path) => extname(path) === '.ts');
}

describe('migpt-core architecture', () => {
  it('publishes host adapters through explicit subpaths', () => {
    expect(packageJson.name).toBe('migpt-core');
    expect(packageJson.main).toBe('dist/src/index.js');
    expect(packageJson.exports).toMatchObject({
      '.': { import: './dist/src/index.js' },
      './openclaw': { import: './dist/entries/openclaw.js' },
      './hermes': { import: './dist/src/adapters/hermes/index.js' },
      './xiaomi': { import: './dist/src/integrations/xiaomi/index.js' },
      './compatibility': {
        import: './dist/src/compatibility/openclaw-v1/index.js',
      },
    });
    expect(packageJson.openclaw.extensions).toEqual(['./dist/entries/openclaw.js']);
    expect(packageJson.bin).toEqual({
      'migpt-hermes-worker': 'dist/entries/hermes-worker.js',
    });
  });

  it('keeps core and the root entry free of host dependencies', async () => {
    const rootEntry = join(root, 'src/index.ts');
    const rootSource = await readFile(rootEntry, 'utf8').catch(() => '');
    expect(rootSource, rootEntry).not.toBe('');
    const files = await sourceFiles(join(root, 'src/core'));
    for (const file of files) {
      const source = await readFile(file, 'utf8');
      expect(source, file).not.toMatch(
        /openclaw\/plugin-sdk|adapters\/(?:openclaw|hermes)|compatibility/,
      );
    }
    expect(rootSource, rootEntry).not.toMatch(
      /openclaw\/plugin-sdk|adapters\/(?:openclaw|hermes)|compatibility/,
    );
  });
});
```

- [ ] **Step 2: Run the test and verify RED**

```bash
npx vitest run tests/architecture/package-boundaries.test.ts
```

Expected: FAIL because the package is still named `migpt-claw`, `src/index.ts` does not exist, and the subpath exports are absent.

- [ ] **Step 3: Commit the failing contract**

```bash
git add tests/architecture/package-boundaries.test.ts
git commit -m "Test migpt-core architecture boundaries"
```

### Task 3: Separate Shared and Xiaomi Infrastructure

**Files:**
- Move: `src/mi/*` to `src/integrations/xiaomi/*`
- Move: `src/utils/codec.ts` to `src/integrations/xiaomi/codec.ts`
- Move: `src/utils/debug.ts` to `src/integrations/xiaomi/debug.ts`
- Move: `src/utils/http.ts` to `src/integrations/xiaomi/http.ts`
- Move: `src/utils/parse.ts` to `src/integrations/xiaomi/parse.ts`
- Move: `src/utils/hash.ts` to `src/shared/hash.ts`
- Move: `src/utils/io.ts` to `src/shared/io.ts`
- Delete: `src/utils/index.ts`
- Modify: all affected TypeScript imports
- Move tests: Xiaomi-specific tests to `tests/integrations/xiaomi/`

- [ ] **Step 1: Move files with Git history preserved**

```bash
mkdir -p src/integrations/xiaomi src/shared tests/integrations/xiaomi
git mv src/mi/*.ts src/integrations/xiaomi/
git mv src/utils/codec.ts src/integrations/xiaomi/codec.ts
git mv src/utils/debug.ts src/integrations/xiaomi/debug.ts
git mv src/utils/http.ts src/integrations/xiaomi/http.ts
git mv src/utils/parse.ts src/integrations/xiaomi/parse.ts
git mv src/utils/hash.ts src/shared/hash.ts
git mv src/utils/io.ts src/shared/io.ts
git rm src/utils/index.ts
git mv tests/core/account-logging.test.ts tests/integrations/xiaomi/account-logging.test.ts
git mv tests/core/credentials.test.ts tests/integrations/xiaomi/credentials.test.ts
git mv tests/core/mina.test.ts tests/integrations/xiaomi/mina.test.ts
git mv tests/core/io.test.ts tests/integrations/xiaomi/io.test.ts
```

- [ ] **Step 2: Rewrite imports to the new ownership paths**

Update imports so that:

```ts
// Core service implementation
import { getMiService } from '../integrations/xiaomi/common.js';

// Xiaomi modules
import { sha1, uuid } from '../../shared/hash.js';
import { readJSON, writeJSON } from '../../shared/io.js';

// Tests
import { MiNA } from '../../../src/integrations/xiaomi/mina.js';
```

No source import may contain `/mi/` or `/utils/` after this step.

- [ ] **Step 3: Run focused tests and the compiler**

```bash
npx vitest run tests/core tests/integrations/xiaomi
npm run build
```

Expected: all selected tests and ESM/DTS builds pass.

- [ ] **Step 4: Commit the integration boundary**

```bash
git add src tests
git commit -m "Separate Xiaomi integration from MiGPT core"
```

### Task 4: Isolate OpenClaw and Compatibility Surfaces

**Files:**
- Move: `src/config.ts` to `src/adapters/openclaw/config.ts`
- Move: `src/runtime.ts` to `src/adapters/openclaw/runtime.ts`
- Move: `src/onboarding.ts` to `src/adapters/openclaw/onboarding.ts`
- Move: `src/openclaw-plugin-sdk.d.ts` to `src/adapters/openclaw/openclaw-plugin-sdk.d.ts`
- Move: `src/service.ts`, `src/message.ts`, `src/speaker.ts` to `src/compatibility/openclaw-v1/`
- Create: `src/compatibility/openclaw-v1/index.ts`
- Delete: `src/channel.ts`, `src/outbound.ts`, `src/types.ts`
- Move tests: `tests/openclaw/*` to `tests/adapters/openclaw/*`

- [ ] **Step 1: Move adapter-owned and compatibility files**

```bash
mkdir -p src/compatibility/openclaw-v1 tests/adapters/openclaw
git mv src/config.ts src/adapters/openclaw/config.ts
git mv src/runtime.ts src/adapters/openclaw/runtime.ts
git mv src/onboarding.ts src/adapters/openclaw/onboarding.ts
git mv src/openclaw-plugin-sdk.d.ts src/adapters/openclaw/openclaw-plugin-sdk.d.ts
git mv src/service.ts src/compatibility/openclaw-v1/service.ts
git mv src/message.ts src/compatibility/openclaw-v1/message.ts
git mv src/speaker.ts src/compatibility/openclaw-v1/speaker.ts
git mv tests/openclaw/*.ts tests/adapters/openclaw/
git rm src/channel.ts src/outbound.ts src/types.ts
```

- [ ] **Step 2: Create the explicit compatibility barrel**

```ts
export { MiService, type MiServiceConfig } from './service.js';
export { MiMessage, type IMessage } from './message.js';
export { MiSpeaker } from './speaker.js';
```

- [ ] **Step 3: Update OpenClaw imports and remove compatibility dependencies**

OpenClaw adapter files must import sibling adapter modules directly:

```ts
import { resolveMiAccount, type ExtendedOpenClawConfig } from './config.js';
import { getMiGPTRuntime } from './runtime.js';
import { miGPTOnboardingAdapter } from './onboarding.js';
```

`rg -n "compatibility|openclaw-v1" src/core src/adapters` must return no matches.

- [ ] **Step 4: Run adapter and compatibility tests**

```bash
npx vitest run tests/adapters/openclaw tests/core
npm run build
```

Expected: OpenClaw mappings, core tests, and declarations pass.

- [ ] **Step 5: Commit the OpenClaw boundary**

```bash
git add src tests
git commit -m "Isolate OpenClaw and legacy compatibility APIs"
```

### Task 5: Isolate Hermes Worker and Python Plugin

**Files:**
- Move: `src/hermes/*` to `src/adapters/hermes/*`
- Create: `src/adapters/hermes/index.ts`
- Move: `hermes-plugin/*` to `plugins/hermes/*`
- Move: `tests/hermes/*` to `tests/adapters/hermes/*`
- Modify: `plugins/hermes/protocol.py`
- Modify: Python test imports and worker-path tests

- [ ] **Step 1: Move Hermes-owned files**

```bash
mkdir -p src/adapters/hermes plugins tests/adapters/hermes
git mv src/hermes/*.ts src/adapters/hermes/
git mv hermes-plugin plugins/hermes
git mv tests/hermes/*.ts tests/adapters/hermes/
```

- [ ] **Step 2: Add the Hermes public barrel**

```ts
export * from './protocol.js';
export * from './worker-runtime.js';
export { runHermesWorker } from './worker.js';
```

- [ ] **Step 3: Fix Python Worker discovery for the nested plugin**

`WorkerClient.resolve_worker_path()` must include this package-relative candidate:

```py
str(
    Path(__file__).resolve().parents[2]
    / "dist"
    / "entries"
    / "hermes-worker.js"
),
```

Add a Python test that creates that file under a temporary `plugins/hermes` layout and asserts `resolve_worker_path()` returns it.

- [ ] **Step 4: Run RED then GREEN for Worker discovery**

Before changing `protocol.py`:

```bash
python3 -m unittest plugins.hermes.tests.test_protocol.ProtocolClientTest.test_resolves_worker_from_migpt_core_layout -v
```

Expected: FAIL because the old path points to `hermes-worker.js` at the package root.

After changing `protocol.py`, run the same command and expect PASS.

- [ ] **Step 5: Run all Hermes tests**

```bash
npx vitest run tests/adapters/hermes
python3 -m unittest discover -s plugins/hermes/tests -v
```

Expected: TypeScript Worker and Python plugin tests pass.

- [ ] **Step 6: Commit the Hermes boundary**

```bash
git add src/adapters/hermes plugins/hermes tests/adapters/hermes
git commit -m "Isolate Hermes adapter and plugin"
```

### Task 6: Build Stable Package Entrypoints

**Files:**
- Create: `src/index.ts`
- Create: `entries/openclaw.ts`
- Create: `entries/hermes-worker.ts`
- Delete: `index.ts`, `hermes-worker.ts`
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `tsup.config.ts`
- Modify: `openclaw.plugin.json`
- Modify: `tests/architecture/package-boundaries.test.ts`
- Modify: `tests/smoke/package.test.ts`

- [ ] **Step 1: Create a host-neutral root barrel**

```ts
export * from './core/config.js';
export * from './core/device-lock.js';
export * from './core/device-session.js';
export * from './core/gateway.js';
export * from './core/message-poller.js';
export * from './core/retry.js';
export * from './core/service-client.js';
export * from './core/speech.js';
export * from './core/types.js';
```

- [ ] **Step 2: Create the OpenClaw registration entry**

```ts
import type { OpenClawPluginApi } from 'openclaw/plugin-sdk';
import { emptyPluginConfigSchema } from 'openclaw/plugin-sdk';
import { miGPTPlugin } from '../src/adapters/openclaw/channel.js';
import { setMiGPTRuntime } from '../src/adapters/openclaw/runtime.js';
import { registerMigptVolumeSkill } from '../src/adapters/openclaw/tools.js';

const plugin = {
  id: 'migpt-core',
  name: 'MiGPT Core',
  description: '小米小爱音箱 OpenClaw Channel 适配器',
  configSchema: emptyPluginConfigSchema(),
  register(api: OpenClawPluginApi) {
    setMiGPTRuntime(api.runtime);
    api.registerChannel({ plugin: miGPTPlugin });
    registerMigptVolumeSkill(api);
  },
};

export default plugin;
export * from '../src/adapters/openclaw/channel.js';
export * from '../src/adapters/openclaw/config.js';
export * from '../src/adapters/openclaw/manager.js';
export * from '../src/adapters/openclaw/onboarding.js';
export * from '../src/adapters/openclaw/runtime.js';
```

- [ ] **Step 3: Create the executable Worker entry**

```ts
#!/usr/bin/env node
import { runHermesWorker } from '../src/adapters/hermes/worker.js';

await runHermesWorker();
```

- [ ] **Step 4: Define exact package exports and files**

Set `name` to `migpt-core`, `main` to `dist/src/index.js`, the five exports from the architecture test, `openclaw.extensions` to `./dist/entries/openclaw.js`, and the Worker bin to `dist/entries/hermes-worker.js`.

Use this build entry list:

```ts
entry: [
  'src/index.ts',
  'entries/openclaw.ts',
  'entries/hermes-worker.ts',
  'src/integrations/xiaomi/index.ts',
  'src/adapters/hermes/index.ts',
  'src/compatibility/openclaw-v1/index.ts',
  'src/**/*.ts',
],
```

Update the package lock root `name` fields without changing dependency versions.

- [ ] **Step 5: Update plugin and skill paths**

Set `openclaw.plugin.json.id` to `migpt-core` and `skills` to:

```json
["./skills/openclaw/migpt-volume"]
```

- [ ] **Step 6: Verify architecture contracts turn GREEN**

```bash
npx vitest run tests/architecture/package-boundaries.test.ts
npm run build
```

Expected: both architecture tests and all build entries pass.

- [ ] **Step 7: Update and run package smoke tests**

The smoke test must assert these exact packaged paths:

```ts
expect(files).toEqual(expect.arrayContaining([
  'dist/src/index.js',
  'dist/entries/openclaw.js',
  'dist/entries/hermes-worker.js',
  'plugins/hermes/plugin.yaml',
  'plugins/hermes/adapter.py',
  'plugins/hermes/skills/speaker-guidelines/SKILL.md',
  'skills/openclaw/migpt-volume/SKILL.md',
  'openclaw.plugin.json',
]));
```

Run:

```bash
npx vitest run tests/smoke/package.test.ts
```

Expected: the tarball contract passes without leaving an untracked archive.

- [ ] **Step 8: Commit the package surface**

```bash
git add entries src package.json package-lock.json tsup.config.ts openclaw.plugin.json tests
git commit -m "Publish migpt-core through stable adapter entries"
```

### Task 7: Align Skills, Documentation, and Repository Metadata

**Files:**
- Move: `skills/migpt-volume/*` to `skills/openclaw/migpt-volume/*`
- Modify: `README.md`
- Modify: `.npmignore`
- Modify: `.gitignore`
- Create: `docs/architecture.md`
- Remove or rewrite: obsolete `migpt-claw` design and plan references in the new repository

- [ ] **Step 1: Move the OpenClaw skill and update references**

```bash
mkdir -p skills/openclaw
git mv skills/migpt-volume skills/openclaw/migpt-volume
```

Replace package and command examples with:

```bash
npm pack
openclaw plugins install ./migpt-core-1.0.0.tgz
npm install --global ./migpt-core-1.0.0.tgz
MIGPT_PACKAGE_ROOT="$(npm root --global)/migpt-core"
ln -s "$MIGPT_PACKAGE_ROOT/plugins/hermes" ~/.hermes/plugins/platforms/migpt
```

- [ ] **Step 2: Rewrite README around MiGPT Core**

README must lead with the core library and then document OpenClaw and Hermes as optional adapters. It must include:

- the five public import paths;
- the ports-and-adapters directory map;
- OpenClaw and Hermes installation/configuration;
- long-conversation and skill behavior;
- security, device ownership, development, and migration notes;
- the real-device testing limitation.

- [ ] **Step 3: Add a concise architecture reference**

`docs/architecture.md` must document this dependency direction:

```text
OpenClaw adapter ----\
                     -> MiGPT Core -> Xiaomi integration -> MiNA / MIoT
Hermes adapter ------/
Compatibility API ---/
```

It must state that reverse imports are prohibited and identify each public package subpath.

- [ ] **Step 4: Update ignore and package documentation rules**

Ensure `.gitignore` and `.npmignore` cover `.env`, `.env.*`, `.migpt`, `.mi*.json`, `__pycache__`, `*.pyc`, test folders, and local archives while preserving `.env.example` if introduced later.

- [ ] **Step 5: Verify naming consistency**

```bash
rg -n "migpt-claw|hermes-plugin|src/mi|src/hermes|skills/migpt-volume" \
  README.md package.json package-lock.json openclaw.plugin.json src entries plugins skills tests
```

Expected: no stale structural or package-name references. Compatibility history docs may mention `migpt-claw` only as the source project.

- [ ] **Step 6: Commit documentation and skills**

```bash
git add README.md docs skills .gitignore .npmignore package.json package-lock.json openclaw.plugin.json tests
git commit -m "Document migpt-core adapters and package layout"
```

### Task 8: Full Verification and Final Repository Commit

**Files:**
- Modify only files required by failures discovered during verification

- [ ] **Step 1: Run the full local check**

```bash
npm run check
```

Expected: all Vitest files, Python unittests, ESM output, and DTS output pass.

- [ ] **Step 2: Run Python syntax and Worker process smoke checks**

```bash
python3 -m py_compile \
  plugins/hermes/__init__.py \
  plugins/hermes/adapter.py \
  plugins/hermes/protocol.py
node dist/entries/hermes-worker.js
```

For the Worker command, send protocol version 1 `initialize` with an empty account list followed by `shutdown`; expect a `ready` response, a success response, exit code 0, and empty stderr.

- [ ] **Step 3: Inspect the final package**

```bash
npm pack --dry-run --json --ignore-scripts --cache /private/tmp/migpt-core-npm-cache
```

Expected: the package is named `migpt-core-1.0.0.tgz`, contains all five built entry surfaces and both skills, and excludes tests, secrets, caches, and bytecode.

- [ ] **Step 4: Verify dependency boundaries and repository state**

```bash
git diff --check
git status --short
git remote -v
```

Expected: no whitespace errors, only intentional staged changes before the final commit, and no Git remotes.

- [ ] **Step 5: Commit any verification fixes**

```bash
git add .
git commit -m "Verify standalone migpt-core package"
```

- [ ] **Step 6: Confirm the final clean state**

```bash
git status --short
git log --oneline -8
```

Expected: clean tracked worktree; recent commits show the architecture contract, boundary migrations, package entries, documentation, and verification.
