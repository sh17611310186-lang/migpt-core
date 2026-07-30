import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { getDataDir } from '../shared/io.js';

export interface DeviceLockOptions {
  accountId: string;
  accountKey?: string;
  deviceId: string;
  host: string;
  dataDir?: string;
  pid?: number;
  isProcessAlive?: (pid: number) => boolean;
}

interface DeviceLockRecord {
  host: string;
  pid: number;
  startedAt: number;
  accountId: string;
  deviceId: string;
}

export class DeviceLockError extends Error {
  readonly code = 'DEVICE_IN_USE';

  constructor(readonly owner?: Partial<DeviceLockRecord>) {
    super(owner?.host
      ? `Device is already in use by ${owner.host}`
      : 'Device ownership lock is already held');
    this.name = 'DeviceLockError';
  }
}

export class DeviceLock {
  readonly path: string;
  private readonly record: DeviceLockRecord;
  private readonly isProcessAlive: (pid: number) => boolean;
  private acquired = false;

  constructor(options: DeviceLockOptions) {
    const digest = createHash('sha256')
      .update(`${options.accountKey ?? options.accountId}:${options.deviceId}`)
      .digest('hex');
    this.path = join(options.dataDir ?? getDataDir(), 'locks', `${digest}.lock`);
    this.record = {
      host: options.host,
      pid: options.pid ?? process.pid,
      startedAt: Date.now(),
      accountId: options.accountId,
      deviceId: options.deviceId,
    };
    this.isProcessAlive = options.isProcessAlive ?? processIsAlive;
  }

  async acquire(): Promise<void> {
    await fs.mkdir(join(this.path, '..'), { recursive: true, mode: 0o700 });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const handle = await fs.open(this.path, 'wx', 0o600);
        try {
          await handle.writeFile(JSON.stringify(this.record), 'utf8');
          await handle.sync();
        } finally {
          await handle.close();
        }
        this.acquired = true;
        return;
      } catch (error) {
        if (!isNodeError(error, 'EEXIST')) throw error;
        const owner = await this.readOwner();
        if (!owner || this.isProcessAlive(owner.pid)) {
          throw new DeviceLockError(owner);
        }
        await fs.unlink(this.path).catch((unlinkError) => {
          if (!isNodeError(unlinkError, 'ENOENT')) throw unlinkError;
        });
      }
    }

    throw new DeviceLockError(await this.readOwner());
  }

  async release(): Promise<void> {
    if (!this.acquired) return;
    const owner = await this.readOwner();
    if (
      owner?.pid === this.record.pid
      && owner.startedAt === this.record.startedAt
    ) {
      await fs.unlink(this.path).catch((error) => {
        if (!isNodeError(error, 'ENOENT')) throw error;
      });
    }
    this.acquired = false;
  }

  private async readOwner(): Promise<DeviceLockRecord | undefined> {
    try {
      const content = await fs.readFile(this.path, 'utf8');
      const owner = JSON.parse(content) as Partial<DeviceLockRecord>;
      if (!Number.isInteger(owner.pid) || (owner.pid ?? 0) <= 0) return undefined;
      return owner as DeviceLockRecord;
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) return undefined;
      return undefined;
    }
  }
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !isNodeError(error, 'ESRCH');
  }
}

function isNodeError(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}
