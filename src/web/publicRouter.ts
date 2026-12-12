import express, { Request, Response, Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import {
  acceptProposalBySlug,
  declineProposalBySlug,
  getProposalWithAuthorBySlug,
  recordPublicView,
} from '../db/proposals.js';

const acceptSchema = z.object({
  accepted_by_name: z
    .string()
    .trim()
    .min(2, 'Please enter your full name to accept.')
    .max(150),
  confirm: z.literal('on', {
    errorMap: () => ({ message: 'Please check the confirmation box before accepting.' }),
  }),
});

const VIEW_COOKIE_PREFIX = 'pp_v_';
const VIEW_DEDUPE_MS = 30 * 60 * 1000;

export function createPublicRouter(pool: Pool, isProduction: boolean): Router {
  const router = express.Router();

  router.get('/:slug', async (req: Request, res: Response, next) => {
    try {
      const slug = String(req.params.slug || '');
      let proposal = await getProposalWithAuthorBySlug(pool, slug);

      if (!proposal || proposal.status === 'draft') {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const isOwner = Boolean(req.currentUser && req.currentUser.id === proposal.user_id);
      const cookieName = `${VIEW_COOKIE_PREFIX}${slug}`;
      const alreadyCountedRecently = Boolean(req.cookies?.[cookieName]);

      if (
        !isOwner &&
        !alreadyCountedRecently &&
        (proposal.status === 'sent' || proposal.status === 'viewed')
      ) {
        const updated = await recordPublicView(pool, proposal.id, {
          user_agent: (req.get('user-agent') || '').slice(0, 120),
        });
        if (updated) {
          proposal = {
            ...proposal,
            status: updated.status,
            view_count: updated.view_count,
            first_viewed_at: updated.first_viewed_at,
          };
        }
        res.cookie(cookieName, '1', {
          maxAge: VIEW_DEDUPE_MS,
          httpOnly: true,
          sameSite: 'lax',
          secure: isProduction,
        });
      }

      res.render('public-proposal', {
        title: `${proposal.title} — ProposalPing`,
        proposal,
        isOwner,
        actionError: null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:slug/accept', async (req: Request, res: Response, next) => {
    try {
      const slug = String(req.params.slug || '');
      const proposal = await getProposalWithAuthorBySlug(pool, slug);

      if (!proposal || proposal.status === 'draft') {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      const parsed = acceptSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).render('public-proposal', {
          title: `${proposal.title} — ProposalPing`,
          proposal,
          isOwner: Boolean(req.currentUser && req.currentUser.id === proposal.user_id),
          actionError: parsed.error.errors[0]?.message || 'Please complete the acceptance form.',
        });
        return;
      }

      const result = await acceptProposalBySlug(pool, slug, parsed.data.accepted_by_name);
      if (!result.proposal) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      if (result.error) {
        res.status(400).render('public-proposal', {
          title: `${proposal.title} — ProposalPing`,
          proposal: { ...proposal, ...result.proposal },
          isOwner: Boolean(req.currentUser && req.currentUser.id === proposal.user_id),
          actionError: result.error,
        });
        return;
      }

      res.redirect(303, `/p/${slug}`);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:slug/decline', async (req: Request, res: Response, next) => {
    try {
      const slug = String(req.params.slug || '');
      const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : undefined;
      const result = await declineProposalBySlug(pool, slug, note);

      if (!result.proposal) {
        res.status(404).render('404', { title: 'Proposal Not Found — ProposalPing' });
        return;
      }

      res.redirect(303, `/p/${slug}`);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
