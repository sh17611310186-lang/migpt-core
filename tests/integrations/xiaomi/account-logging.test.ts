import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAccount } from '../../../src/integrations/xiaomi/account.js';
import { Http } from '../../../src/integrations/xiaomi/http.js';

describe('Xiaomi account logging', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not log configured credential values on authentication failure', async () => {
    const calls: unknown[][] = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => calls.push(args));
    vi.spyOn(console, 'error').mockImplementation((...args) => calls.push(args));
    vi.spyOn(Http, 'get').mockResolvedValue({ isError: true, status: 401 } as never);

    await getAccount({
      sid: 'micoapi',
      userId: 'userid-sentinel',
      password: 'password-sentinel',
      passToken: 'passtoken-sentinel',
    } as never);

    const output = JSON.stringify(calls);
    expect(output).not.toContain('userid-sentinel');
    expect(output).not.toContain('password-sentinel');
    expect(output).not.toContain('passtoken-sentinel');
  });
});
