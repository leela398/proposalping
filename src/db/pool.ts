import { Pool, PoolConfig } from 'pg';
import { Pool as NeonPool, neonConfig } from '@neondatabase/serverless';
import ws from 'ws';

let pool: Pool | null = null;

function shouldUseSsl(databaseUrl: string, isProduction: boolean): boolean {
  if (databaseUrl.includes('sslmode=disable')) {
    return false;
  }
  if (databaseUrl.includes('sslmode=require') || databaseUrl.includes('neon.tech')) {
    return true;
  }
  const isLocalHost =
    databaseUrl.includes('localhost') ||
    databaseUrl.includes('127.0.0.1') ||
    databaseUrl.includes('@postgres:');
  return isProduction && !isLocalHost;
}

function sanitizePgUrl(databaseUrl: string): string {
  try {
    const parsed = new URL(databaseUrl);
    if (parsed.searchParams.has('channel_binding')) {
      parsed.searchParams.delete('channel_binding');
    }
    if (parsed.searchParams.get('sslmode') === 'require' && !parsed.searchParams.has('uselibpqcompat')) {
      parsed.searchParams.set('uselibpqcompat', 'true');
    }
    return parsed.toString();
  } catch {
    return databaseUrl;
  }
}

function isNeonHost(databaseUrl: string): boolean {
  return databaseUrl.includes('neon.tech');
}

function isPort5432BlockedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ECONNREFUSED';
}

export async function initPool(databaseUrl: string, isProduction: boolean): Promise<Pool> {
  if (pool) {
    return pool;
  }

  const pgUrl = sanitizePgUrl(databaseUrl);
  const config: PoolConfig = {
    connectionString: pgUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  };

  if (shouldUseSsl(pgUrl, isProduction)) {
    config.ssl = { rejectUnauthorized: false };
  }

  const pgPool = new Pool(config);
  pgPool.on('error', (err) => {
    console.error('[db] Unexpected idle client error:', err.message);
  });

  try {
    await pgPool.query('SELECT 1');
    pool = pgPool;
    return pool;
  } catch (err) {
    if (isNeonHost(databaseUrl) && isPort5432BlockedError(err)) {
      console.warn(
        '[db] Direct TCP port 5432 connection to Neon failed; falling back to Neon WebSocket over port 443.'
      );
      await pgPool.end().catch(() => undefined);

      neonConfig.webSocketConstructor = ws;
      const neonPool = new NeonPool({ connectionString: pgUrl }) as unknown as Pool;
      neonPool.on('error', (neonErr) => {
        console.error('[db] Unexpected Neon pool error:', neonErr.message);
      });
      await neonPool.query('SELECT 1');
      pool = neonPool;
      return pool;
    }

    await pgPool.end().catch(() => undefined);
    throw err;
  }
}

export function getPool(): Pool {
  if (!pool) {
    throw new Error('Database pool has not been initialized. Call initPool() first.');
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
