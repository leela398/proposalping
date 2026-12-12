import { loadConfig } from '../src/config/env.js';
import { closePool, initPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';

async function main() {
  const config = loadConfig();
  const pool = await initPool(config.databaseUrl, config.isProduction);
  try {
    await runMigrations(pool);
    const res = await pool.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
       ORDER BY table_name`
    );
    console.log('Tables present:', res.rows.map((r) => r.table_name).join(', '));
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error('Database check failed:', err);
  process.exit(1);
});
