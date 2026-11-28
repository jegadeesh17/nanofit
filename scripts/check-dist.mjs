// Fails the build when dist/ contains something that must never reach the public bundle:
//   - the fake transport marker (the scripted model),
//   - an assignment to the App Check debug token global (the Firebase SDK only reads it, so a bare-name check would always fail),
//   - the App Check debug token setting: its name, and the value of VITE_APPCHECK_DEBUG_TOKEN in the local env files,
//   - the temporary hackathon project's id, when a lab env file is present.
// Usage: node scripts/check-dist.mjs [--dist <dir>] [--env-dir <dir>] [--lab-env <file>]
// The options default to dist/, the project root and <env-dir>/.env.lab; they exist so the guard can be tested on fixtures.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_MARKER = '__NANOFIT_FAKE__';
const DEBUG_TOKEN_NAME = 'VITE_APPCHECK_DEBUG_TOKEN';
// Env files in the env directory whose debug token value must not appear in dist/.
const TOKEN_ENV_FILES = ['.env', '.env.production', '.env.local', '.env.production.local'];
// An assignment, not a read: `=` followed by something other than `=`. Matches `x.FIREBASE_APPCHECK_DEBUG_TOKEN = y`, not `==`, `===` or `!==`.
const DEBUG_TOKEN_ASSIGNMENT = /FIREBASE_APPCHECK_DEBUG_TOKEN\s*=(?!=)/;

function fail(message) {
  console.error(`check-dist: ${message}`);
  process.exitCode = 1;
  return undefined;
}

function readOption(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} needs a path`);
  return path.resolve(value);
}

function listFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

// Reads the id from a KEY=VALUE line. The value is returned to the caller and never printed.
function readLabProjectId(file) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*VITE_FIREBASE_PROJECT_ID\s*=\s*(.*?)\s*$/.exec(line);
    if (match) return match[1].replace(/^(["'])(.*)\1$/, '$2');
  }
  return '';
}

// Returns the non-empty values assigned to DEBUG_TOKEN_NAME in an env file. Values are returned to the caller and never printed.
function readDebugTokenValues(file) {
  const values = [];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*VITE_APPCHECK_DEBUG_TOKEN\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const value = match[1].replace(/^(["'])(.*)\1$/, '$2').trim();
    if (value) values.push(value);
  }
  return values;
}

function main() {
  let distDir;
  let envDir;
  let labEnvFile;
  try {
    distDir = readOption('--dist', path.join(root, 'dist'));
    envDir = readOption('--env-dir', root);
    labEnvFile = readOption('--lab-env', path.join(envDir, '.env.lab'));
  } catch (err) {
    return fail(err.message);
  }

  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
    return fail(`${path.basename(distDir)}/ not found; run "npm run build" or "npm run build:fake" first`);
  }

  const forbidden = [
    { matches: (text) => text.includes(FAKE_MARKER), describe: (rel) => `fake transport marker ${FAKE_MARKER} in dist/${rel}` },
    { matches: (text) => DEBUG_TOKEN_ASSIGNMENT.test(text), describe: (rel) => `App Check debug token assignment in dist/${rel}` },
    { matches: (text) => text.includes(DEBUG_TOKEN_NAME), describe: (rel) => `App Check debug token setting name ${DEBUG_TOKEN_NAME} in dist/${rel}` },
  ];

  let tokenValueCount = 0;
  for (const name of TOKEN_ENV_FILES) {
    const file = path.join(envDir, name);
    if (!existsSync(file)) continue;
    for (const value of readDebugTokenValues(file)) {
      tokenValueCount += 1;
      forbidden.push({
        matches: (text) => text.includes(value),
        describe: (rel) => `App Check debug token value found in dist/${rel} (from ${name})`,
      });
    }
  }

  const checkLab = existsSync(labEnvFile);
  if (checkLab) {
    const labProjectId = readLabProjectId(labEnvFile);
    if (!labProjectId) {
      return fail('the lab env file has no VITE_FIREBASE_PROJECT_ID, so dist/ cannot be checked for the temporary project');
    }
    forbidden.push({
      matches: (text) => text.includes(labProjectId),
      describe: (rel) => `temporary project id found in dist/${rel}`,
    });
  }

  const files = listFiles(distDir);
  if (files.length === 0) return fail('dist/ contains no files');

  const findings = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const relative = path.relative(distDir, file).split(path.sep).join('/');
    for (const { matches, describe } of forbidden) {
      if (matches(text)) findings.push(describe(relative));
    }
  }

  if (findings.length > 0) {
    for (const finding of findings) console.error(`check-dist: ${finding}`);
    return fail(`${findings.length} forbidden string(s) in the build output`);
  }

  const tokenNote = tokenValueCount > 0 ? ', no App Check debug token value' : '';
  console.log(`check-dist: ok, ${files.length} files scanned, no fake marker, no App Check debug token name or assignment${tokenNote}${checkLab ? ', no temporary project id' : ''}`);
  return undefined;
}

main();
