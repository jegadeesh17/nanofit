// Starts Vitest from the canonical working directory.
// On Windows a lower-case drive letter in the shell's directory (for example `c:` from Git Bash)
// makes Vitest load two copies of its runner and every test fails to collect.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const cwd = realpathSync.native(process.cwd());
const entry = realpathSync.native(path.join(path.dirname(require.resolve('vitest/package.json')), 'vitest.mjs'));
const result = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(result.status ?? 1);
