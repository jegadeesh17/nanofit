// Checks the Firebase Hosting config against the deployment runbook, so the documented headers, rewrites and project
// stay in step with the file that actually deploys. Reads only committed files: no env files, no network.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

interface HostingHeader {
  source: string;
  headers: { key: string; value: string }[];
}
interface FirebaseConfig {
  hosting: {
    public: string;
    ignore: string[];
    rewrites: { source: string; destination: string }[];
    headers: HostingHeader[];
  };
}

const firebase = JSON.parse(read('firebase.json')) as FirebaseConfig;
const firebaserc = JSON.parse(read('.firebaserc')) as { projects: Record<string, string> };
const runbook = read('docs/DEPLOYMENT.md');

function headerFor(source: string): string | undefined {
  return firebase.hosting.headers.find((h) => h.source === source)?.headers.find((h) => h.key === 'Cache-Control')?.value;
}

describe('Firebase Hosting config', () => {
  it('publishes the folder the production build writes, which is also the folder check-dist scans', () => {
    expect(firebase.hosting.public).toBe('dist');
    // Vite's default output folder; the config must not move it without the build and the check moving with it.
    expect(read('vite.config.ts')).not.toMatch(/outDir/);
  });

  it('rewrites every path to index.html, so a deep link such as /?step=results loads the app', () => {
    expect(firebase.hosting.rewrites).toEqual([{ source: '**', destination: '/index.html' }]);
    expect(runbook).toContain('/?step=results');
  });

  it('caches hashed assets for a year and never caches index.html or the root', () => {
    expect(headerFor('/assets/**')).toBe('public, max-age=31536000, immutable');
    expect(headerFor('/index.html')).toBe('no-cache');
    expect(headerFor('/')).toBe('no-cache');
    // Vite's default asset folder is the one the cache rule names.
    expect(read('vite.config.ts')).not.toMatch(/assetsDir/);
  });

  it('keeps the config file and dotfiles out of the published site', () => {
    expect(firebase.hosting.ignore).toEqual(expect.arrayContaining(['firebase.json', '**/.*', '**/node_modules/**']));
  });

  it('gives the same cache headers the deployment runbook tells the owner to expect', () => {
    expect(runbook).toContain('public, max-age=31536000, immutable');
    expect(runbook).toContain('`/` returns `Cache-Control: no-cache`');
  });

  it('names exactly one Firebase project, as default, and the runbook deploys to that alias', () => {
    expect(Object.keys(firebaserc.projects)).toEqual(['default']);
    expect(runbook).toContain(`\`${firebaserc.projects.default}\``);
    expect(runbook).toContain('--only hosting --project default');
    expect(runbook).not.toMatch(/deploy[^\n]*\blab\b/);
  });
});

describe('repository ignore rules for secrets and build output', () => {
  const rules = new Set(read('.gitignore').split(/\r?\n/).map((line) => line.trim()));

  it('ignores every env file except the committed example', () => {
    expect(rules.has('.env')).toBe(true);
    expect(rules.has('.env.*')).toBe(true);
    expect(rules.has('!.env.example')).toBe(true);
  });

  it('ignores the Firebase CLI cache and the build output', () => {
    expect(rules.has('.firebase/')).toBe(true);
    expect(rules.has('dist/')).toBe(true);
  });
});

describe('App Check provider', () => {
  // The retired provider name is assembled from parts so this file does not contain it literally.
  const RETIRED_PROVIDER = ['ReCaptcha', 'V3Provider'].join('');

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(full);
      return /\.(ts|tsx|mjs|js)$/.test(name) ? [full] : [];
    });
  }

  it('no source, test or script names the retired reCAPTCHA v3 provider', () => {
    const offenders = ['src', 'e2e', 'scripts']
      .flatMap((dir) => sourceFiles(path.join(ROOT, dir)))
      .filter((file) => readFileSync(file, 'utf8').includes(RETIRED_PROVIDER))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it('the runbook names the reCAPTCHA Enterprise provider and the setting that holds its site key', () => {
    expect(runbook).toContain('reCAPTCHA Enterprise');
    expect(runbook).toContain('VITE_RECAPTCHA_SITE_KEY');
  });
});
