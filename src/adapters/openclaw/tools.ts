import type { OpenClawPluginApi } from 'openclaw/plugin-sdk';
import { publicFailureCode } from '../../core/config.js';
import { openClawManager } from './manager.js';

interface DeviceInput {
  accountId?: string;
  device?: string;
}

const targetProperties = {
  accountId: {
    type: 'string',
    description: '可选的 MiGPT 账户 ID',
  },
  device: {
    type: 'string',
    description: '可选的音箱名称或设备 ID',
  },
};

export function registerMigptVolumeSkill(api: OpenClawPluginApi): void {
  api.registerTool({
    name: 'set_volume',
    description: '设置小爱音箱的音量',
    inputSchema: {
      type: 'object',
      properties: {
        volume: {
          type: 'number',
          description: '音量大小（6-100）',
          minimum: 6,
          maximum: 100,
        },
        ...targetProperties,
      },
      required: ['volume'],
    },
    execute: async (input: DeviceInput & { volume: number }) => {
      try {
        await openClawManager.setVolume({
          accountId: input.accountId,
          deviceId: input.device,
        }, input.volume);
        return { success: true, message: `音量已设置为 ${input.volume}` };
      } catch (error) {
        return { success: false, error: errorMessage(error) };
      }
    },
  });

  api.registerTool({
    name: 'get_volume',
    description: '获取小爱音箱的当前音量',
    inputSchema: {
      type: 'object',
      properties: targetProperties,
    },
    execute: async (input: DeviceInput = {}) => {
      try {
        const volume = await openClawManager.getVolume({
          accountId: input.accountId,
          deviceId: input.device,
        });
        if (volume === undefined) {
          return { success: false, error: '设备未返回音量' };
        }
        return { success: true, volume };
      } catch (error) {
        return { success: false, error: errorMessage(error) };
      }
    },
  });
}

function errorMessage(error: unknown): string {
  return publicFailureCode(error);
}
