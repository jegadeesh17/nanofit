import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The test wrapper starts Vitest from the project root.
const ROOT = process.cwd();

// Placeholder values for every setting, passed through the process so no real env file is read.
const PLACEHOLDER_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: 'PLACEHOLDER_API_KEY',
  VITE_FIREBASE_AUTH_DOMAIN: 'placeholder-auth.example.test',
  VITE_FIREBASE_PROJECT_ID: 'placeholder-project-id',
  VITE_FIREBASE_APP_ID: '1:000:web:placeholderapp',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '000111222',
  VITE_FIREBASE_STORAGE_BUCKET: 'placeholder-bucket.example.test',
  VITE_RECAPTCHA_SITE_KEY: 'PLACEHOLDER_SITE_KEY',
};

// Messages that only the recording exporter (and its call site in the App) can produce. They sit in the dev-only branch,
// so a production build must drop them; the exporter itself is never reachable without the Export recording button.
const EXPORTER_ONLY_TEXT = [
  'Cannot export: the run is not graded yet.',
  'Cannot export: only a live run can be recorded, not a replay.',
  'Chrome did not report its version, so the recording cannot be dated.',
];

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe('production bundle without the dev-only recording exporter', () => {
  let workDir = '';
  let combined = '';
  const previousEnv: Record<string, string | undefined> = {};
  const previousNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), 'nanofit-export-build-'));
    const outDir = path.join(workDir, 'dist');
    const envDir = mkdtempSync(path.join(workDir, 'empty-env-'));
    for (const [name, value] of Object.entries(PLACEHOLDER_ENV)) {
      previousEnv[name] = process.env[name];
      process.env[name] = value;
    }
    // Vitest sets NODE_ENV to "test"; a production build must see "production" so import.meta.env.DEV is false.
    process.env.NODE_ENV = 'production';
    try {
      await build({
        root: ROOT,
        mode: 'production',
        envDir,
        logLevel: 'silent',
        build: { outDir, emptyOutDir: true, write: true },
      });
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      for (const [name, value] of Object.entries(previousEnv)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    combined = listFiles(outDir)
      .filter((file) => /\.(js|html)$/.test(file))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
  }, 120_000);

  afterAll(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it('contains app text that every build shows, so the scan below is looking at the real bundle', () => {
    expect(combined).toContain('Live run on this device');
  });

  for (const text of EXPORTER_ONLY_TEXT) {
    it(`drops the exporter-only message "${text.slice(0, 40)}…" from the production output`, () => {
      expect(combined).not.toContain(text);
    });
  }
});
