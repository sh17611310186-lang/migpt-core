import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    'src/index.ts',
    'entries/openclaw.ts',
    'entries/hermes-worker.ts',
    'src/integrations/xiaomi/index.ts',
    'src/adapters/hermes/index.ts',
    'src/compatibility/openclaw-v1/index.ts',
    'src/**/*.ts',
  ],
  format: ['esm'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  bundle: false,
  external: ['openclaw/plugin-sdk', 'node-fetch'],
  noExternal: [],
});
