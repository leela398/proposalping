import connectPgSimple from 'connect-pg-simple';
import cookieParser from 'cookie-parser';
import express, { Express, NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import session from 'express-session';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { AppConfig } from './config/env.js';
import { createMcpRouter } from './mcp/router.js';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  renderMultilineText,
  renderSafeMarkdown,
} from './utils/format.js';
import { createAppRouter } from './web/appRouter.js';
import { createAuthRouter } from './web/authRouter.js';
import { attachLocals } from './web/middleware.js';
import { createPublicRouter } from './web/publicRouter.js';

export function createApp(pool: Pool, config: AppConfig): Express {
  const app = express();

  const viewsDir = fs.existsSync(path.join(process.cwd(), 'views'))
    ? path.join(process.cwd(), 'views')
    : path.resolve(__dirname, '../views');
  const publicDir = fs.existsSync(path.join(process.cwd(), 'public'))
    ? path.join(process.cwd(), 'public')
    : path.resolve(__dirname, '../public');

  app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', viewsDir);

  app.locals.formatMoney = formatMoney;
  app.locals.formatDate = formatDate;
  app.locals.formatDateTime = formatDateTime;
  app.locals.renderSafeMarkdown = renderSafeMarkdown;
  app.locals.renderMultilineText = renderMultilineText;

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          formAction: ["'self'"],
        },
      },
    })
  );

  app.use(express.static(publicDir));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', async (_req: Request, res: Response) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({
        ok: true,
        status: 'healthy',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[health] DB check failed:', (err as Error).message);
      res.status(503).json({
        ok: false,
        status: 'unhealthy',
      });
    }
  });

  // Stateless MCP endpoint (no session middleware needed)
  const mcpLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      jsonrpc: '2.0',
      error: { code: -32002, message: 'Rate limit exceeded. Please slow down.' },
      id: null,
    },
  });
  app.use('/mcp', mcpLimiter, createMcpRouter(pool, config.baseUrl));

  // Web session middleware (Postgres-backed)
  const PgSession = connectPgSimple(session);
  app.use(
    session({
      name: 'proposalping.sid',
      store: new PgSession({
        pool,
        tableName: 'session',
        createTableIfMissing: false,
      }),
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProduction,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      },
    })
  );

  app.use(attachLocals(pool));

  app.use('/', createAuthRouter(pool));
  app.use('/app', createAppRouter(pool, config.baseUrl));
  app.use('/p', createPublicRouter(pool, config.isProduction));

  app.use((req: Request, res: Response) => {
    if (req.path.startsWith('/mcp')) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(404).render('404', { title: 'Page Not Found — ProposalPing' });
  });

  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] Unhandled error:', err);
    if (res.headersSent) return;
    if (req.path.startsWith('/mcp')) {
      res.status(500).json({ error: 'Internal server error' });
      return;
    }
    res.status(500).render('error', {
      title: 'Server Error — ProposalPing',
      statusCode: 500,
      message: 'Something went wrong on our end. Please try again in a moment.',
    });
  });

  return app;
}
