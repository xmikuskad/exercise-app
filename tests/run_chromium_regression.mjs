import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';

const browser = process.env.CHROME_BIN || chromium.executablePath();
for (const test of ['tests/check_fitcamp.mjs', 'tests/check_workout_sync.mjs']) {
  const result = spawnSync(process.execPath, [test], {
    stdio:'inherit',
    env:{...process.env, CHROME_BIN:browser},
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}
