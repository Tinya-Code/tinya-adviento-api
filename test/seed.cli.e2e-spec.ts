import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const cli = path.resolve('dist/seed/seed.cli.js');

/**
 * The seed CLI is a process boundary: whatever it reports has to be visible in
 * the terminal and reflected in the exit code. A swallowed rejection here looks
 * exactly like "the seed ran and did nothing".
 *
 * Requires `npm run build` first; skipped otherwise so `test:e2e` still runs
 * on a clean checkout.
 */
describe.skipIf(!existsSync(cli))('seed CLI exit code', () => {
  const runWithoutSuperadminPassword = () =>
    spawnSync(process.execPath, [cli], {
      // Empty string is falsy for the gate, and dotenv never overrides an
      // existing variable, so this forces the refusal without touching
      // Firestore.
      env: { ...process.env, SEED_SUPERADMIN_PASSWORD: '' },
      encoding: 'utf8',
      timeout: 60_000,
    });

  it('exits non-zero and names the missing variable when a gate refuses', () => {
    const result = runWithoutSuperadminPassword();

    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain(
      'SEED_SUPERADMIN_PASSWORD is not set',
    );
  });

  it('does not report success when it refused to seed', () => {
    const result = runWithoutSuperadminPassword();

    expect(`${result.stdout}${result.stderr}`).not.toContain('Seed OK');
  });
});
