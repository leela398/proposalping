import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: 'development' | 'production' | 'test';
  isProduction: boolean;
  databaseUrl: string;
  sessionSecret: string;
  baseUrl: string;
  demoMcpToken: string | undefined;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function loadConfig(): AppConfig {
  const nodeEnvRaw = (process.env.NODE_ENV || 'development').toLowerCase();
  const nodeEnv: AppConfig['nodeEnv'] =
    nodeEnvRaw === 'production'
      ? 'production'
      : nodeEnvRaw === 'test'
        ? 'test'
        : 'development';

  const port = Number.parseInt(process.env.PORT || '3000', 10);
  if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value: ${process.env.PORT}`);
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL environment variable is required. Set it in .env or your host environment.'
    );
  }

  const isProduction = nodeEnv === 'production';
  const sessionSecret =
    process.env.SESSION_SECRET?.trim() ||
    (isProduction
      ? ''
      : 'dev-only-insecure-session-secret-change-in-production');

  if (!sessionSecret) {
    throw new Error('SESSION_SECRET environment variable is required in production.');
  }

  const baseUrl = normalizeBaseUrl(
    process.env.BASE_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      `http://localhost:${port}`
  );

  const demoMcpToken = process.env.DEMO_MCP_TOKEN?.trim() || undefined;

  return {
    port,
    nodeEnv,
    isProduction,
    databaseUrl,
    sessionSecret,
    baseUrl,
    demoMcpToken,
  };
}
