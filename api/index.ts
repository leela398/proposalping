import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { runMigrations } from '../src/db/migrate.js';
import { initPool } from '../src/db/pool.js';
import { seedIfEmpty } from '../src/db/seed.js';

let appPromise: Promise<Express> | null = null;

function getApp(): Promise<Express> {
  if (!appPromise) {
    appPromise = (async () => {
      if (!process.env.BASE_URL && process.env.VERCEL_URL) {
        process.env.BASE_URL = `https://${process.env.VERCEL_URL}`;
      }
      const config = loadConfig();
      const pool = await initPool(config.databaseUrl, config.isProduction);
      await runMigrations(pool);
      await seedIfEmpty(pool, config.demoMcpToken);
      return createApp(pool, config);
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const maybePreparsed = req as IncomingMessage & { body?: unknown; _body?: boolean };
  if (maybePreparsed.body !== undefined && maybePreparsed._body === undefined) {
    maybePreparsed._body = true;
  }

  const app = await getApp();
  return app(req as unknown as Parameters<Express>[0], res as unknown as Parameters<Express>[1]);
}
