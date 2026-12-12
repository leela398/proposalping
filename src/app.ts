import express, { Express } from 'express';
import { createApp } from './createApp.js';
import { loadConfig } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { initPool } from './db/pool.js';
import { seedIfEmpty } from './db/seed.js';

const app = express();
let innerAppPromise: Promise<Express> | null = null;

function getInnerApp(): Promise<Express> {
  if (!innerAppPromise) {
    innerAppPromise = (async () => {
      if (!process.env.BASE_URL) {
        const vercelHost =
          process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
        if (vercelHost) {
          process.env.BASE_URL = `https://${vercelHost}`;
        }
      }
      const config = loadConfig();
      const pool = await initPool(config.databaseUrl, config.isProduction);
      await runMigrations(pool);
      await seedIfEmpty(pool, config.demoMcpToken);
      return createApp(pool, config);
    })().catch((err) => {
      innerAppPromise = null;
      throw err;
    });
  }
  return innerAppPromise;
}

app.use(async (req, res, next) => {
  try {
    const innerApp = await getInnerApp();
    innerApp(req, res, next);
  } catch (err) {
    next(err);
  }
});

export default app;
