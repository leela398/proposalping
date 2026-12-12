import { loadConfig } from './config/env.js';
import { createApp } from './createApp.js';
import { runMigrations } from './db/migrate.js';
import { closePool, initPool } from './db/pool.js';
import { seedIfEmpty } from './db/seed.js';

async function main() {
  const config = loadConfig();
  const pool = await initPool(config.databaseUrl, config.isProduction);
  await runMigrations(pool);
  await seedIfEmpty(pool, config.demoMcpToken);

  const app = createApp(pool, config);
  const server = app.listen(config.port, () => {
    console.log(`[server] ProposalPing listening on port ${config.port} (${config.nodeEnv})`);
    console.log(`[server] BASE_URL: ${config.baseUrl}`);
  });

  const shutdown = async () => {
    console.log('[server] Shutting down gracefully...');
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
