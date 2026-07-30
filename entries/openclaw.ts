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
export * from '../src/adapters/openclaw/inbound.js';
export * from '../src/adapters/openclaw/manager.js';
export * from '../src/adapters/openclaw/onboarding.js';
export * from '../src/adapters/openclaw/outbound.js';
export * from '../src/adapters/openclaw/runtime.js';
export * from '../src/adapters/openclaw/tools.js';
