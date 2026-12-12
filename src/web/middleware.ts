import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';
import { findUserById, toSafeUser } from '../db/users.js';
import { SafeUser } from '../db/types.js';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    csrfToken?: string;
    flash?: { type: 'success' | 'error'; message: string };
  }
}

declare global {
  namespace Express {
    interface Request {
      currentUser?: SafeUser;
    }
  }
}

export function attachLocals(pool: Pool) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.session && !req.session.csrfToken) {
        req.session.csrfToken = crypto.randomBytes(24).toString('hex');
      }

      if (req.session?.userId) {
        const user = await findUserById(pool, req.session.userId);
        if (user) {
          req.currentUser = toSafeUser(user);
        } else {
          req.session.userId = undefined;
        }
      }

      res.locals.currentUser = req.currentUser || null;
      res.locals.csrfToken = req.session?.csrfToken || '';
      res.locals.flash = req.session?.flash || null;
      if (req.session?.flash) {
        delete req.session.flash;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.currentUser) {
    res.redirect('/login');
    return;
  }
  next();
}

export function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  const expected = req.session?.csrfToken;
  const provided = typeof req.body?._csrf === 'string' ? req.body._csrf : '';
  if (!expected || !provided || provided !== expected) {
    res.status(403).render('error', {
      title: 'Forbidden',
      statusCode: 403,
      message: 'Your session expired or the security token was invalid. Please refresh and try again.',
    });
    return;
  }
  next();
}
