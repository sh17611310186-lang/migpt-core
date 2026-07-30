import type { OpenClawPluginApi } from 'openclaw/plugin-sdk';
import { emptyPluginConfigSchema } from 'openclaw/plugin-sdk';
import { miGPTPlugin } from './src/adapters/openclaw/channel.js';
import { setMiGPTRuntime } from './src/adapters/openclaw/runtime.js';
import { registerMigptVolumeSkill } from './src/adapters/openclaw/tools.js';

const plugin = {
  id: 'migpt-claw',
  name: 'MiGPT',
  description: '小米小爱音箱 OpenClaw Channel 适配器',
  configSchema: emptyPluginConfigSchema(),
  register(api: OpenClawPluginApi) {
    setMiGPTRuntime(api.runtime);
    api.registerChannel({ plugin: miGPTPlugin });
    registerMigptVolumeSkill(api);
  },
};

export default plugin;

export { miGPTPlugin } from './src/adapters/openclaw/channel.js';
export { setMiGPTRuntime, getMiGPTRuntime } from './src/adapters/openclaw/runtime.js';
export { miGPTOnboardingAdapter } from './src/adapters/openclaw/onboarding.js';
export * from './src/compatibility/openclaw-v1/index.js';
export * from './src/core/config.js';
export * from './src/core/device-lock.js';
export * from './src/core/device-session.js';
export * from './src/core/gateway.js';
export * from './src/core/message-poller.js';
export * from './src/core/retry.js';
export * from './src/core/service-client.js';
export * from './src/core/speech.js';
export * from './src/core/types.js';
export * from './src/adapters/openclaw/manager.js';
export * from './src/adapters/hermes/protocol.js';
export * from './src/adapters/openclaw/config.js';
