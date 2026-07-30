import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json';

const projectRoot = fileURLToPath(new URL('../..', import.meta.url));

describe('package surface', () => {
  it('declares both host adapters', () => {
    expect(packageJson.name).toBe('migpt-core');
    expect(packageJson.files).toEqual(
      expect.arrayContaining([
        'dist',
        'plugins/hermes/*.py',
        'plugins/hermes/plugin.yaml',
        'plugins/hermes/skills',
        'skills/openclaw',
      ]),
    );
    expect(packageJson.description).toContain('OpenClaw');
    expect(packageJson.description).toContain('Hermes');
    expect(packageJson.keywords).toEqual(
      expect.arrayContaining(['openclaw', 'hermes']),
    );
    expect(packageJson.scripts).toMatchObject({
      prepack: 'npm run build',
      test: 'vitest run',
      'test:python': 'python3 -m unittest discover -s plugins/hermes/tests -v',
    });
  });

  it('packs both adapters and their skills', () => {
    const environment = {
      ...process.env,
      npm_config_cache: join(tmpdir(), 'migpt-npm-cache'),
    };
    execFileSync('npm', ['run', 'build'], {
      cwd: projectRoot,
      encoding: 'utf8',
      env: environment,
    });
    const output = execFileSync(
      'npm',
      ['pack', '--dry-run', '--json', '--ignore-scripts'],
      {
        cwd: projectRoot,
        encoding: 'utf8',
        env: environment,
      },
    );
    const [pack] = JSON.parse(output) as Array<{
      files: Array<{ path: string }>;
    }>;
    const files = pack.files.map(({ path }) => path);

    expect(files).toEqual(expect.arrayContaining([
      'dist/src/index.js',
      'dist/entries/openclaw.js',
      'dist/entries/hermes-worker.js',
      'plugins/hermes/plugin.yaml',
      'plugins/hermes/adapter.py',
      'plugins/hermes/skills/speaker-guidelines/SKILL.md',
      'skills/openclaw/migpt-volume/SKILL.md',
      'openclaw.plugin.json',
    ]));
    expect(files.some((path) => path.includes('/tests/'))).toBe(false);
    expect(files.some((path) => (
      path.includes('__pycache__')
      || path.endsWith('.pyc')
      || path.includes('.migpt')
      || path.includes('.mi.json')
      || path === 'index.ts'
      || path === 'hermes-worker.ts'
    ))).toBe(false);
  });
});
