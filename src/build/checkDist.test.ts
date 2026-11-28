// Runs scripts/check-dist.mjs against fixture directories under the OS temp folder, so the guard
// is exercised without touching the real dist/ or the real env files.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// scripts/vitest.mjs starts Vitest from the project root, so the script path is resolved from there.
const script = path.resolve(process.cwd(), 'scripts', 'check-dist.mjs');
const TOKEN = 'fixture-debug-token-7f3a9c';

let workRoot: string;
let distDir: string;
let envDir: string;

beforeEach(() => {
  workRoot = mkdtempSync(path.join(tmpdir(), 'check-dist-'));
  distDir = path.join(workRoot, 'dist');
  envDir = path.join(workRoot, 'env');
  mkdirSync(path.join(distDir, 'assets'), { recursive: true });
  mkdirSync(envDir, { recursive: true });
  writeFileSync(path.join(distDir, 'assets', 'app.js'), 'export const ready = true;\n');
});

afterEach(() => {
  rmSync(workRoot, { recursive: true, force: true });
});

function runGuard(extra: string[] = []) {
  const result = spawnSync(process.execPath, [script, '--dist', distDir, '--env-dir', envDir, ...extra], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function writeEnv(name: string, text: string) {
  writeFileSync(path.join(envDir, name), text);
}

describe('check-dist guard', () => {
  it('passes on a clean dist when the env directory is empty', () => {
    const result = runGuard();
    expect(result.status).toBe(0);
    expect(result.output).toContain('check-dist: ok, 1 files scanned');
  });

  it('fails when dist contains the App Check debug token setting name only', () => {
    writeFileSync(path.join(distDir, 'assets', 'app.js'), 'const name = "VITE_APPCHECK_DEBUG_TOKEN";\n');
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('App Check debug token setting name VITE_APPCHECK_DEBUG_TOKEN in dist/assets/app.js');
  });

  it('fails when dist contains the token value without the setting name or an assignment', () => {
    writeEnv('.env', `VITE_APPCHECK_DEBUG_TOKEN=${TOKEN}\n`);
    writeFileSync(path.join(distDir, 'assets', 'app.js'), `const t = "${TOKEN}";\n`);
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('App Check debug token value found in dist/assets/app.js (from .env)');
    expect(result.output).not.toContain(TOKEN);
  });

  it('fails on the token value from a file other than .env and names that file', () => {
    writeEnv('.env.production.local', `VITE_APPCHECK_DEBUG_TOKEN="${TOKEN}"\n`);
    writeFileSync(path.join(distDir, 'index.html'), `<script>${TOKEN}</script>`);
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('App Check debug token value found in dist/index.html (from .env.production.local)');
    expect(result.output).not.toContain(TOKEN);
  });

  it('passes on a clean dist when the env directory holds a token that is not in the build', () => {
    writeEnv('.env.local', `VITE_APPCHECK_DEBUG_TOKEN=${TOKEN}\n`);
    const result = runGuard();
    expect(result.status).toBe(0);
    expect(result.output).toContain('no App Check debug token value');
  });

  it('ignores an empty token value so it does not match every file', () => {
    writeEnv('.env', 'VITE_APPCHECK_DEBUG_TOKEN=\n');
    writeEnv('.env.local', 'VITE_APPCHECK_DEBUG_TOKEN=""\n');
    const result = runGuard();
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('App Check debug token value found');
  });

  it('fails on the debug token assignment to the SDK global', () => {
    writeFileSync(path.join(distDir, 'assets', 'app.js'), 'self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;\n');
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('App Check debug token assignment in dist/assets/app.js');
  });

  it('still reads the SDK comparison without failing', () => {
    writeFileSync(path.join(distDir, 'assets', 'app.js'), 'if (self.FIREBASE_APPCHECK_DEBUG_TOKEN === undefined) {}\n');
    const result = runGuard();
    expect(result.status).toBe(0);
  });

  it('fails on the fake transport marker', () => {
    writeFileSync(path.join(distDir, 'assets', 'app.js'), 'const fake = "__NANOFIT_FAKE__";\n');
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('fake transport marker __NANOFIT_FAKE__ in dist/assets/app.js');
  });

  it('fails when dist contains the temporary project id from the lab env file', () => {
    writeEnv('.env.lab', 'VITE_FIREBASE_PROJECT_ID=fixture-lab-project\n');
    writeFileSync(path.join(distDir, 'assets', 'app.js'), 'const p = "fixture-lab-project";\n');
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('temporary project id found in dist/assets/app.js');
  });

  it('fails when the lab env file has no project id', () => {
    writeEnv('.env.lab', 'VITE_FIREBASE_API_KEY=x\n');
    const result = runGuard();
    expect(result.status).toBe(1);
    expect(result.output).toContain('the lab env file has no VITE_FIREBASE_PROJECT_ID');
  });

  it('fails when the dist directory does not exist', () => {
    const result = spawnSync(process.execPath, [script, '--dist', path.join(workRoot, 'missing'), '--env-dir', envDir], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(`${result.stderr}`).toContain('missing/ not found');
  });

  it('fails when --dist is given without a path', () => {
    const result = spawnSync(process.execPath, [script, '--dist'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(`${result.stderr}`).toContain('--dist needs a path');
  });
});
