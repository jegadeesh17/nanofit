import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The test wrapper starts Vitest from the project root.
const ROOT = process.cwd();

const DEBUG_TOKEN = 'SENTINEL_DEBUG_TOKEN_123';
const SENTINEL_ENV: Record<string, string> = {
  VITE_FIREBASE_API_KEY: 'SENTINEL_API_KEY_456',
  VITE_FIREBASE_AUTH_DOMAIN: 'sentinel-auth.example.test',
  VITE_FIREBASE_PROJECT_ID: 'sentinel-project-id',
  VITE_FIREBASE_APP_ID: '1:000:web:sentinelapp',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '000111222',
  VITE_FIREBASE_STORAGE_BUCKET: 'sentinel-bucket.example.test',
  VITE_RECAPTCHA_SITE_KEY: 'SENTINEL_SITE_KEY_789',
  VITE_APPCHECK_DEBUG_TOKEN: DEBUG_TOKEN,
};

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe('production bundle', () => {
  let workDir = '';
  let outDir = '';
  let files: string[] = [];
  let combined = '';
  const previousEnv: Record<string, string | undefined> = {};
  const previousNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), 'nanofit-build-'));
    outDir = path.join(workDir, 'dist');
    // An empty env directory means no real env file is read; the values below come only from the process.
    const envDir = mkdtempSync(path.join(workDir, 'empty-env-'));
    for (const [name, value] of Object.entries(SENTINEL_ENV)) {
      previousEnv[name] = process.env[name];
      process.env[name] = value;
    }
    // `vite build` runs with NODE_ENV=production; Vitest sets it to "test", which would make Vite compile a development build.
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
    files = listFiles(outDir);
    combined = files.map((file) => readFileSync(file, 'utf8')).join('\n');
  }, 120_000);

  afterAll(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it('emits JavaScript output', () => {
    expect(files.some((file) => file.endsWith('.js'))).toBe(true);
  });

  it('contains the public Firebase config, proving the live path was bundled', () => {
    expect(combined).toContain(SENTINEL_ENV.VITE_FIREBASE_API_KEY);
    expect(combined).toContain(SENTINEL_ENV.VITE_RECAPTCHA_SITE_KEY);
  });

  it('never contains the App Check debug token value, even when it is set in the environment', () => {
    expect(combined).not.toContain(DEBUG_TOKEN);
  });

  it('never refers to the App Check debug token variable by name', () => {
    expect(combined).not.toContain('VITE_APPCHECK_DEBUG_TOKEN');
  });
});
