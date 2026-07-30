import { describe, expect, it, vi } from 'vitest';
import { HermesWorkerRuntime } from '../../../src/adapters/hermes/worker-runtime.js';

function fakeGateway() {
  return {
    startAccount: vi.fn().mockResolvedValue([]),
    playText: vi.fn().mockResolvedValue(undefined),
    playAudio: vi.fn().mockResolvedValue(undefined),
    getVolume: vi.fn().mockResolvedValue(32),
    setVolume: vi.fn().mockResolvedValue(undefined),
    listStatus: vi.fn().mockReturnValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
}

describe('HermesWorkerRuntime', () => {
  it('rejects unsupported protocol versions', async () => {
    const runtime = new HermesWorkerRuntime(fakeGateway());
    const response = await runtime.handle({
      version: 2,
      type: 'get_status',
      requestId: 'r1',
    });
    expect(response).toMatchObject({
      version: 1,
      type: 'error',
      requestId: 'r1',
      error: { code: 'UNSUPPORTED_VERSION', retryable: false },
    });
  });

  it('correlates device commands and inbound events', async () => {
    const gateway = fakeGateway();
    const events: unknown[] = [];
    const runtime = new HermesWorkerRuntime(gateway, (event) => events.push(event));
    await expect(runtime.handle({
      version: 1,
      type: 'play_text',
      requestId: 'r2',
      accountId: 'main',
      deviceId: 'kitchen',
      text: '你好',
    })).resolves.toMatchObject({ type: 'response', requestId: 'r2' });
    expect(gateway.playText).toHaveBeenCalledWith({
      accountId: 'main', deviceId: 'kitchen',
    }, '你好');

    await runtime.deliverInbound({
      id: 'message', accountId: 'main', deviceId: 'kitchen',
      deviceName: '厨房音箱', text: '在吗', timestamp: 20,
    });
    expect(events[0]).toMatchObject({
      version: 1,
      type: 'inbound_message',
      message: { id: 'message', text: '在吗' },
    });
  });

  it('starts initialized accounts and shuts down idempotently', async () => {
    const gateway = fakeGateway();
    const runtime = new HermesWorkerRuntime(gateway);
    const account = {
      accountId: 'main', enabled: true, userId: 'user', password: 'secret',
      devices: ['kitchen'], speakerControl: 'mina', heartbeat: 1000,
      timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
      announceOnStart: false, startupMessage: 'ready',
      acknowledgeOnReceive: false, receiveMessage: '收到',
    };
    expect(await runtime.handle({
      version: 1, type: 'initialize', requestId: 'init', accounts: [account],
    })).toMatchObject({ type: 'ready', requestId: 'init' });
    expect(await runtime.handle({
      version: 1, type: 'start', requestId: 'start',
    })).toMatchObject({ type: 'response', requestId: 'start' });
    await runtime.handle({ version: 1, type: 'shutdown', requestId: 'stop-1' });
    await runtime.handle({ version: 1, type: 'shutdown', requestId: 'stop-2' });
    expect(gateway.stop).toHaveBeenCalledTimes(1);
  });

  it('reports startup failure when no configured device connects', async () => {
    const gateway = fakeGateway();
    const failedStatus = {
      accountId: 'main', deviceId: 'kitchen', deviceName: 'kitchen',
      state: 'error' as const, lastError: 'REQUEST_FAILED',
    };
    gateway.startAccount.mockResolvedValue([failedStatus]);
    gateway.listStatus.mockReturnValue([failedStatus]);
    const runtime = new HermesWorkerRuntime(gateway);
    const account = {
      accountId: 'main', enabled: true, userId: 'user', password: 'secret',
      devices: ['kitchen'], speakerControl: 'mina' as const, heartbeat: 1000,
      timeout: 5000, streaming: true, textChunkLimit: 200, debug: false,
      announceOnStart: false, startupMessage: 'ready',
      acknowledgeOnReceive: false, receiveMessage: 'received',
    };
    await runtime.handle({
      version: 1, type: 'initialize', requestId: 'init', accounts: [account],
    });

    await expect(runtime.handle({
      version: 1, type: 'start', requestId: 'start',
    })).resolves.toMatchObject({
      type: 'error',
      error: { code: 'START_FAILED', retryable: true },
    });
  });
});
