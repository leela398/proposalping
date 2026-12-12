import express, { Request, Response, Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import {
  createProposal,
  deleteProposal,
  getProposalById,
  getProposalEvents,
  listProposals,
  publishProposal,
  unpublishProposal,
  updateProposal,
} from '../db/proposals.js';
import { ProposalStatus } from '../db/types.js';
import { regenerateMcpToken } from '../db/users.js';
import { requireAuth, verifyCsrf } from './middleware.js';

const ALLOWED_STATUSES: ProposalStatus[] = ['draft', 'sent', 'viewed', 'accepted', 'declined'];

const proposalFormSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(200),
  client_name: z.string().trim().min(1, 'Client name is required.').max(200),
  client_email: z
    .string()
    .trim()
    .email('Client email must be valid.')
    .or(z.literal(''))
    .optional(),
  intro: z.string().trim().min(1, 'Introduction is required.'),
  scope: z.string().trim().min(1, 'Scope is required.'),
  deliverables: z.string().trim().min(1, 'Deliverables are required.'),
  price_amount: z.coerce
    .number({ invalid_type_error: 'Price must be a valid number.' })
    .min(0, 'Price must be 0 or greater.'),
  currency: z.string().trim().min(3, 'Currency code is required.').max(10).default('INR'),
  timeline: z.string().trim().min(1, 'Timeline is required.').max(200),
  terms: z.string().optional().default(''),
});

function parseIdParam(raw: string): number | null {
  const id = Number.parseInt(raw, 10);
  if (!Number.isInteger(id) || id <= 0 || String(id) !== raw) return null;
  return id;
}

export function createAppRouter(pool: Pool, baseUrl: string): Router {
  const router = express.Router();

  router.use(requireAuth);

  router.get('/', async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const rawStatus = typeof req.query.status === 'string' ? req.query.status : 'all';
      const activeStatus = ALLOWED_STATUSES.includes(rawStatus as ProposalStatus)
        ? (rawStatus as ProposalStatus)
        : undefined;

      const allProposals = await listProposals(pool, user.id);
      const proposals = activeStatus
        ? allProposals.filter((p) => p.status === activeStatus)
        : allProposals;

      const counts = {
        all: allProposals.length,
        draft: allProposals.filter((p) => p.status === 'draft').length,
        sent: allProposals.filter((p) => p.status === 'sent').length,
        viewed: allProposals.filter((p) => p.status === 'viewed').length,
        accepted: allProposals.filter((p) => p.status === 'accepted').length,
        declined: allProposals.filter((p) => p.status === 'declined').length,
      };

      const mcpUrl = `${baseUrl}/mcp/${user.mcp_token}`;

      res.render('dashboard', {
        title: 'Dashboard — ProposalPing',
        proposals,
        counts,
        activeStatus: activeStatus || 'all',
        mcpUrl,
        baseUrl,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/mcp-token/regenerate', verifyCsrf, async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      await regenerateMcpToken(pool, user.id);
      req.session.flash = {
        type: 'success',
        message: 'MCP token regenerated. Update your Claude connector URL with the new link.',
      };
      res.redirect('/app');
    } catch (err) {
      next(err);
    }
  });

  router.get('/proposals/new', (_req: Request, res: Response) => {
    res.render('proposal-new', {
      title: 'New Proposal — ProposalPing',
      error: null,
      values: {
        title: '',
        client_name: '',
        client_email: '',
        intro: '',
        scope: '',
        deliverables: '',
        price_amount: '',
        currency: 'INR',
        timeline: '',
        terms: '',
      },
    });
  });

  router.post('/proposals/new', verifyCsrf, async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const parsed = proposalFormSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).render('proposal-new', {
          title: 'New Proposal — ProposalPing',
          error: parsed.error.errors[0]?.message || 'Please check the form fields.',
          values: req.body,
        });
        return;
      }

      const proposal = await createProposal(
        pool,
        user.id,
        {
          ...parsed.data,
          client_email: parsed.data.client_email || null,
          status: 'draft',
        },
        'web'
      );

      req.session.flash = {
        type: 'success',
        message: 'Draft proposal created.',
      };
      res.redirect(`/app/proposals/${proposal.id}`);
    } catch (err) {
      next(err);
    }
  });

  router.get('/proposals/:id', async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const id = parseIdParam(String(req.params.id));
      if (!id) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const proposal = await getProposalById(pool, user.id, id);
      if (!proposal) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const events = await getProposalEvents(pool, proposal.id);
      const publicUrl = `${baseUrl}/p/${proposal.slug}`;

      res.render('proposal-edit', {
        title: `${proposal.title} — ProposalPing`,
        proposal,
        events,
        publicUrl,
        error: null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/proposals/:id', verifyCsrf, async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const id = parseIdParam(String(req.params.id));
      if (!id) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const existing = await getProposalById(pool, user.id, id);
      if (!existing) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const parsed = proposalFormSchema.safeParse(req.body);
      if (!parsed.success) {
        const events = await getProposalEvents(pool, existing.id);
        res.status(400).render('proposal-edit', {
          title: `${existing.title} — ProposalPing`,
          proposal: {
            ...existing,
            ...req.body,
            price_amount: Number(req.body.price_amount) || existing.price_amount,
          },
          events,
          publicUrl: `${baseUrl}/p/${existing.slug}`,
          error: parsed.error.errors[0]?.message || 'Please check the form fields.',
        });
        return;
      }

      await updateProposal(
        pool,
        user.id,
        id,
        {
          ...parsed.data,
          client_email: parsed.data.client_email || null,
        },
        'web'
      );

      req.session.flash = {
        type: 'success',
        message: 'Proposal changes saved.',
      };
      res.redirect(`/app/proposals/${id}`);
    } catch (err) {
      next(err);
    }
  });

  router.post('/proposals/:id/publish', verifyCsrf, async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const id = parseIdParam(String(req.params.id));
      if (!id) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const result = await publishProposal(pool, user.id, id, 'web');
      if (!result.proposal) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      req.session.flash = result.error
        ? { type: 'error', message: result.error }
        : { type: 'success', message: 'Proposal published! The public link is now live.' };
      res.redirect(`/app/proposals/${id}`);
    } catch (err) {
      next(err);
    }
  });

  router.post('/proposals/:id/unpublish', verifyCsrf, async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const id = parseIdParam(String(req.params.id));
      if (!id) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const result = await unpublishProposal(pool, user.id, id);
      if (!result.proposal) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      req.session.flash = result.error
        ? { type: 'error', message: result.error }
        : { type: 'success', message: 'Proposal reverted to draft. Public link is now hidden.' };
      res.redirect(`/app/proposals/${id}`);
    } catch (err) {
      next(err);
    }
  });

  router.post('/proposals/:id/delete', verifyCsrf, async (req: Request, res: Response, next) => {
    try {
      const user = req.currentUser!;
      const id = parseIdParam(String(req.params.id));
      if (!id) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const deleted = await deleteProposal(pool, user.id, id);
      if (!deleted) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      req.session.flash = {
        type: 'success',
        message: 'Proposal deleted.',
      };
      res.redirect('/app');
    } catch (err) {
      next(err);
    }
  });

  return router;
}
