// The sample recordings are committed, public and the only source of truth for replays, so they must carry no project
// identifiers or keys, and every recording file must be registered with the sample loader.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RECORDINGS_DIR = path.join(process.cwd(), 'src', 'samples', 'recordings');
const LOADER = readFileSync(path.join(process.cwd(), 'src', 'samples', 'index.ts'), 'utf8');

const files = readdirSync(RECORDINGS_DIR).filter((name) => name.endsWith('.json'));

// Shapes of identifiers that name a Firebase or Google Cloud project, an app or a key. None may appear in a recording.
const PROJECT_IDENTIFIERS: { name: string; pattern: RegExp }[] = [
  { name: 'Google API key', pattern: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: 'Firebase app id', pattern: /\b1:\d+:web:[0-9a-f]+/ },
  { name: 'Firebase or App Engine host', pattern: /\.(firebaseapp\.com|appspot\.com|web\.app)\b/ },
  { name: 'project id key', pattern: /"(projectId|project_id|project)"\s*:/ },
  { name: 'Google Cloud resource path', pattern: /projects\/[a-z][a-z0-9-]{4,}/ },
];

describe('committed sample recordings', () => {
  it('contains at least one recording file', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${file} carries no project identifier or key`, () => {
      const text = readFileSync(path.join(RECORDINGS_DIR, file), 'utf8');
      const found = PROJECT_IDENTIFIERS.filter(({ pattern }) => pattern.test(text)).map(({ name }) => name);
      expect(found).toEqual([]);
    });

    it(`${file} is imported by the sample loader, so it can be listed and replayed`, () => {
      const stem = file.replace(/\.json$/, '');
      expect(LOADER).toContain(`./recordings/${stem}.json`);
    });
  }

  it('the sample loader imports only recording files that exist', () => {
    const imported = [...LOADER.matchAll(/from '\.\/recordings\/([^']+\.json)'/g)].map((m) => m[1]);
    expect(imported.length).toBe(files.length);
    for (const name of imported) expect(files).toContain(name);
  });
});
