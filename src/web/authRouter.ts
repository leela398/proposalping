import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import express, { Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { Pool } from 'pg';
import { z } from 'zod';
import { createUser, findUserByEmail } from '../db/users.js';

const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
  email: z.string().trim().email('Please enter a valid email address.').max(200),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password is too long.'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

export function createAuthRouter(pool: Pool): Router {
  const router = express.Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: 'Too many authentication attempts. Please try again in a few minutes.',
  });

  router.get('/', (req: Request, res: Response) => {
    res.render('landing', {
      title: 'ProposalPing — Turn Claude drafts into tracked client proposals',
    });
  });

  router.get('/signup', (req: Request, res: Response) => {
    if (req.currentUser) {
      res.redirect('/app');
      return;
    }
    res.render('auth', {
      title: 'Sign Up — ProposalPing',
      mode: 'signup',
      error: null,
      values: { name: '', email: '' },
    });
  });

  router.post('/signup', authLimiter, async (req: Request, res: Response, next) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).render('auth', {
          title: 'Sign Up — ProposalPing',
          mode: 'signup',
          error: parsed.error.errors[0]?.message || 'Invalid signup input.',
          values: {
            name: String(req.body?.name || ''),
            email: String(req.body?.email || ''),
          },
        });
        return;
      }

      const existing = await findUserByEmail(pool, parsed.data.email);
      if (existing) {
        res.status(409).render('auth', {
          title: 'Sign Up — ProposalPing',
          mode: 'signup',
          error: 'An account with this email already exists. Please log in instead.',
          values: { name: parsed.data.name, email: parsed.data.email },
        });
        return;
      }

      const passwordHash = await bcrypt.hash(parsed.data.password, 10);
      const user = await createUser(pool, {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
      });

      req.session.regenerate((regenErr) => {
        if (regenErr) {
          next(regenErr);
          return;
        }
        req.session.userId = user.id;
        req.session.csrfToken = crypto.randomBytes(24).toString('hex');
        req.session.flash = {
          type: 'success',
          message: 'Welcome to ProposalPing! Copy your MCP URL below to connect Claude.',
        };
        res.redirect('/app');
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/login', (req: Request, res: Response) => {
    if (req.currentUser) {
      res.redirect('/app');
      return;
    }
    res.render('auth', {
      title: 'Log In — ProposalPing',
      mode: 'login',
      error: null,
      values: { name: '', email: '' },
    });
  });

  router.post('/login', authLimiter, async (req: Request, res: Response, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).render('auth', {
          title: 'Log In — ProposalPing',
          mode: 'login',
          error: parsed.error.errors[0]?.message || 'Invalid email or password.',
          values: { name: '', email: String(req.body?.email || '') },
        });
        return;
      }

      const user = await findUserByEmail(pool, parsed.data.email);
      const valid = user ? await bcrypt.compare(parsed.data.password, user.password_hash) : false;

      if (!user || !valid) {
        res.status(401).render('auth', {
          title: 'Log In — ProposalPing',
          mode: 'login',
          error: 'Incorrect email or password.',
          values: { name: '', email: parsed.data.email },
        });
        return;
      }

      req.session.regenerate((regenErr) => {
        if (regenErr) {
          next(regenErr);
          return;
        }
        req.session.userId = user.id;
        req.session.csrfToken = crypto.randomBytes(24).toString('hex');
        res.redirect('/app');
      });
    } catch (err) {
      next(err);
    }
  });

  const handleLogout = (req: Request, res: Response) => {
    req.session.destroy(() => {
      res.clearCookie('proposalping.sid');
      res.redirect('/login');
    });
  };

  router.post('/logout', handleLogout);
  router.get('/logout', handleLogout);

  return router;
}
