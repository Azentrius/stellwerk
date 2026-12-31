// For the command line's tests on Windows: it takes itself to be on Linux, so that the ways for macOS and Linux
// are tried on a developer's Windows too. Loaded with --import before the command line. Windows keeps no such
// permissions, so every file counts as the user's alone here; the real ones are tested where they exist. It
// starts no program: whatever a mistake leads to, the machine it runs on stays as it is.
//
// SPDX-License-Identifier: Apache-2.0

import cp from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const USER = 1000;
Object.defineProperty(process, 'platform', { value: 'linux' });
process.getuid = () => USER;
for (const name of ['statSync', 'lstatSync'] as const) {
  const real = fs[name] as (...args: unknown[]) => fs.Stats | undefined;
  (fs as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    const stat = real.apply(fs, args);
    if (stat) Object.assign(stat, { uid: USER, mode: Number(stat.mode) & ~0o077 });
    return stat;
  };
}
for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync'] as const) {
  (cp as unknown as Record<string, unknown>)[name] = (program: string) => {
    throw new Error(`the test does not let the command line start ${program}`);
  };
}
syncBuiltinESMExports();
