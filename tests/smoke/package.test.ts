import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json';

describe('package surface', () => {
  it('ships both host adapters', () => {
    expect(packageJson.files).toEqual(
      expect.arrayContaining(['dist', 'hermes-plugin', 'skills']),
    );
    expect(packageJson.scripts).toMatchObject({
      test: 'vitest run',
      'test:python': 'python3 -m unittest discover -s hermes-plugin/tests -v',
    });
  });
});
