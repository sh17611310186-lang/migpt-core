import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { DeviceLock, DeviceLockError } from '../../src/core/device-lock.js';

describe('DeviceLock', () => {
  it('rejects a second live owner and removes the lock on release', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'migpt-lock-'));
    const first = new DeviceLock({
      accountId: 'main', deviceId: 'kitchen', host: 'openclaw', dataDir,
      pid: 100, isProcessAlive: () => true,
    });
    const second = new DeviceLock({
      accountId: 'main', deviceId: 'kitchen', host: 'hermes', dataDir,
      pid: 200, isProcessAlive: () => true,
    });

    await first.acquire();
    await expect(second.acquire()).rejects.toMatchObject<DeviceLockError>({
      code: 'DEVICE_IN_USE',
    });
    await first.release();
    await expect(second.acquire()).resolves.toBeUndefined();
    await second.release();
  });

  it('recovers a lock whose owner process no longer exists', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'migpt-lock-'));
    const lock = new DeviceLock({
      accountId: 'main', deviceId: 'kitchen', host: 'hermes', dataDir,
      pid: 200, isProcessAlive: (pid) => pid === 200,
    });
    await mkdir(join(dataDir, 'locks'), { recursive: true });
    await writeFile(lock.path, JSON.stringify({
      accountId: 'main', deviceId: 'kitchen', host: 'openclaw',
      pid: 999, startedAt: 1,
    }));

    await lock.acquire();
    expect(JSON.parse(await readFile(lock.path, 'utf8')).pid).toBe(200);
    await lock.release();
  });

  it('uses the Xiaomi account identity across different host aliases', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'migpt-lock-'));
    const first = new DeviceLock({
      accountId: 'openclaw-home', accountKey: 'xiaomi-user',
      deviceId: 'kitchen', host: 'openclaw', dataDir,
      pid: 100, isProcessAlive: () => true,
    });
    const second = new DeviceLock({
      accountId: 'hermes-home', accountKey: 'xiaomi-user',
      deviceId: 'kitchen', host: 'hermes', dataDir,
      pid: 200, isProcessAlive: () => true,
    });

    expect(first.path).toBe(second.path);
    await first.acquire();
    await expect(second.acquire()).rejects.toMatchObject<DeviceLockError>({
      code: 'DEVICE_IN_USE',
    });
    await first.release();
  });
});
