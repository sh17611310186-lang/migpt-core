import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const { getAccount } = vi.hoisted(() => ({ getAccount: vi.fn() }));
vi.mock('../../../src/integrations/xiaomi/account.js', () => ({ getAccount }));

import { getMiService } from '../../../src/integrations/xiaomi/common.js';
import { MiNA } from '../../../src/integrations/xiaomi/mina.js';

describe('Xiaomi credentials', () => {
  it('attempts an existing PassToken session without requiring a password', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'migpt-credentials-'));
    getAccount.mockImplementation(async (input) => ({
      ...input,
      serviceToken: 'service-token',
      pass: { code: 0, passToken: input.passToken, ssecurity: 'security' },
      device: { deviceID: 'kitchen' },
    }));

    const service = await getMiService({
      service: 'mina',
      userId: '123456789',
      passToken: 'pass-token',
      did: 'kitchen',
      dataDir,
    });

    expect(service).toBeInstanceOf(MiNA);
    expect(getAccount).toHaveBeenCalledOnce();
  });
});
