import { afterEach, describe, expect, it, vi } from 'vitest';
import { MiNA } from '../../../src/integrations/xiaomi/mina.js';
import { Http } from '../../../src/integrations/xiaomi/http.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MiNA', () => {
  it('surfaces conversation request failures to the polling retry path', async () => {
    vi.spyOn(Http, 'get').mockResolvedValue({
      isError: true,
      code: 'ETIMEDOUT',
      message: 'Xiaomi request failed',
      error: {},
    });
    const mina = new MiNA({
      sid: 'micoapi',
      userId: '123',
      serviceToken: 'service-token',
      device: {
        deviceID: 'device-id',
        deviceId: 'device-id',
        miotDID: 'miot-id',
        name: '厨房音箱',
        alias: '厨房音箱',
        mac: '00:00:00:00:00:00',
        hardware: 'LX06',
        serialNumber: 'serial-number',
        rom: '1.0.0',
      },
    });

    await expect(mina.getConversations()).rejects.toMatchObject({
      code: 'XIAOMI_REQUEST_FAILED',
    });
  });
});
