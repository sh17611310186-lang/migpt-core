import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json';

const root = fileURLToPath(new URL('../..', import.meta.url));

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [path];
  }));
  return nested.flat().filter((path) => extname(path) === '.ts');
}

describe('migpt-core architecture', () => {
  it('publishes host adapters through explicit subpaths', () => {
    expect(packageJson.name).toBe('migpt-core');
    expect(packageJson.main).toBe('dist/src/index.js');
    expect(packageJson.exports).toMatchObject({
      '.': { import: './dist/src/index.js' },
      './openclaw': { import: './dist/entries/openclaw.js' },
      './hermes': { import: './dist/src/adapters/hermes/index.js' },
      './xiaomi': { import: './dist/src/integrations/xiaomi/index.js' },
      './compatibility': {
        import: './dist/src/compatibility/openclaw-v1/index.js',
      },
    });
    expect(packageJson.openclaw.extensions).toEqual(['./dist/entries/openclaw.js']);
    expect(packageJson.bin).toEqual({
      'migpt-hermes-worker': 'dist/entries/hermes-worker.js',
    });
  });

  it('keeps core and the root entry free of host dependencies', async () => {
    const rootEntry = join(root, 'src/index.ts');
    const rootSource = await readFile(rootEntry, 'utf8').catch(() => '');
    expect(rootSource, rootEntry).not.toBe('');
    const files = await sourceFiles(join(root, 'src/core'));
    for (const file of files) {
      const source = await readFile(file, 'utf8');
      expect(source, file).not.toMatch(
        /openclaw\/plugin-sdk|adapters\/(?:openclaw|hermes)|compatibility/,
      );
    }
    expect(rootSource, rootEntry).not.toMatch(
      /openclaw\/plugin-sdk|adapters\/(?:openclaw|hermes)|compatibility/,
    );
  });
});
