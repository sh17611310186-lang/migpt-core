import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readJSON, writeJSON } from '../../../src/shared/io.js';

describe('credential cache IO', () => {
  it('creates private directories and files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'migpt-io-'));
    const dataDir = join(root, 'state');

    await writeJSON('account.json', { token: 'secret' }, dataDir);

    expect(await readJSON('account.json', dataDir)).toEqual({ token: 'secret' });
    expect((await stat(dataDir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dataDir, 'account.json'))).mode & 0o777).toBe(0o600);
  });
});
