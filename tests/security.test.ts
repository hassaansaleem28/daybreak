import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const sentinel = `SENSITIVE-${randomUUID()}`;
test('local console exposes only generated reference and verdict; hostile PATH and npm_execpath are ignored', () => {
  mkdirSync('.daybreak', { recursive: true });
  const dir = mkdtempSync(resolve('.daybreak/fake-'));
  writeFileSync(`${dir}/npm`, `#!/bin/sh\ntouch "${dir}/ran"\nexit 1\n`, { mode: 0o700 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, npm_execpath: `${dir}/npm` };
  const result = spawnSync(process.execPath, ['src/main.ts','offline','--id',sentinel], { env, encoding: 'utf8' });
  assert.equal(existsSync(`${dir}/ran`), false);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^runs\/recovery-[a-f0-9]+\/report.md\nBLOCKED\n$/);
  assert.equal((result.stdout + result.stderr).includes(sentinel), false);
});
test('invalid input errors do not echo arguments', () => {
  const result = spawnSync(process.execPath, ['src/main.ts','offline',`--${sentinel}`], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.ok(!(result.stdout + result.stderr).includes(sentinel));
});
