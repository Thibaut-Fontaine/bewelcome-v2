import { pathToFileURL } from 'node:url';
import { loadConfig, requireDatabaseUrl } from '../config.js';
import { migrateDatabase } from './migrate.js';
import { createPool } from './pool.js';

/**
 * CLI entrypoint for `npm run migrate`.
 * Reads DATABASE_URL from the process environment (no .env loading) and
 * applies pending migrations in order. Prints only migration filenames and
 * counts; connection URLs and credentials are never printed.
 */
export async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = createPool(requireDatabaseUrl(config));
  try {
    const result = await migrateDatabase(pool, {
      log: (line) => process.stdout.write(`${line}\n`),
    });
    process.stdout.write(
      `Migrations: ${result.applied.length} applied, ${result.skipped.length} skipped.\n`,
    );
  } finally {
    await pool.end();
  }
}

const entryArgument = process.argv[1];
const isEntrypoint =
  entryArgument !== undefined &&
  import.meta.url === pathToFileURL(entryArgument).href;

if (isEntrypoint) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown migration error';
    process.stderr.write(`Migration failed: ${message}\n`);
    process.exitCode = 1;
  });
}
