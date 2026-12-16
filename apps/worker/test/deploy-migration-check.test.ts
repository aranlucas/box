import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { z } from 'zod';

// Workers Builds deploys main but never applies D1 migrations. #34 shipped code that queries
// `bags` before migration 0005 was in production. deploy:ci runs db:check:remote first, so a
// deploy waits until production D1 has every migration. These tests pin that contract.

const worker = new URL('..', import.meta.url);
const { scripts } = z
  .object({ scripts: z.record(z.string(), z.string()) })
  .parse(JSON.parse(readFileSync(new URL('package.json', worker), 'utf8')));

function script(name: string): string {
  const command = scripts[name];
  if (command === undefined) {
    throw new Error(`apps/worker/package.json has no ${name} script`);
  }
  return command;
}

/** The database the Worker binds as DB, read from the deployed configuration. */
function productionDatabaseId(): string {
  const config = readFileSync(new URL('cloudflare.config.ts', worker), 'utf8');
  const binding = /DB: bindings\.d1\(\{\s*id: '([0-9a-f-]{36})'/.exec(config);
  if (!binding?.[1]) {
    throw new Error('cloudflare.config.ts no longer has a recognizable DB id');
  }
  return binding[1];
}

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** Runs db:check:remote the way pnpm does (`sh -c`), with a stand-in `cf` shell function. */
function runCheck(cfStdout: string, cfStatus = 0) {
  const fakeCf = `cf() { printf 'cf %s\\n' "$*" >&2; printf '%s' ${quote(cfStdout)}; return ${cfStatus}; }`;
  return spawnSync('sh', ['-c', `${fakeCf}\n${script('db:check:remote')}`], {
    cwd: decodeURIComponent(worker.pathname),
    encoding: 'utf8',
  });
}

it('runs the migration check before the deploy', () => {
  expect(script('deploy:ci')).toBe('pnpm run db:check:remote && cf deploy --no-provision');
});

it('lets the deploy continue when production D1 has no unapplied migrations', () => {
  const run = runCheck('[]');
  expect(run.status).toBe(0);
  expect(run.stderr).toContain(`cf d1 migrations list ${productionDatabaseId()} --dir migrations`);
});

it('stops the deploy and names each unapplied migration', () => {
  const run = runCheck(
    JSON.stringify([{ Name: '0007_add_column.sql' }, { Name: '0008_backfill.sql' }], null, 2),
  );
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('0007_add_column.sql');
  expect(run.stderr).toContain('0008_backfill.sql');
});

it('stops the deploy when the check cannot list migrations', () => {
  const run = runCheck('', 1);
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('Deploy stopped');
});
