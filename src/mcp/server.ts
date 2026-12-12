import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Pool } from 'pg';
import { z } from 'zod';
import {
  createProposal,
  getProposalById,
  getProposalEvents,
  listProposals,
  publishProposal,
  updateProposal,
} from '../db/proposals.js';
import { Proposal, SafeUser } from '../db/types.js';

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorResult(message: string) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}

function buildUrls(baseUrl: string, proposal: Proposal) {
  return {
    edit_url: `${baseUrl}/app/proposals/${proposal.id}`,
    public_url: `${baseUrl}/p/${proposal.slug}`,
  };
}

function formatProposalSummary(baseUrl: string, proposal: Proposal) {
  const urls = buildUrls(baseUrl, proposal);
  return {
    id: proposal.id,
    title: proposal.title,
    client_name: proposal.client_name,
    price_amount: proposal.price_amount,
    currency: proposal.currency,
    status: proposal.status,
    view_count: proposal.view_count,
    created_at: proposal.created_at.toISOString(),
    ...urls,
  };
}

function formatProposalFull(baseUrl: string, proposal: Proposal) {
  const urls = buildUrls(baseUrl, proposal);
  return {
    id: proposal.id,
    slug: proposal.slug,
    title: proposal.title,
    client_name: proposal.client_name,
    client_email: proposal.client_email,
    intro: proposal.intro,
    scope: proposal.scope,
    deliverables: proposal.deliverables,
    price_amount: proposal.price_amount,
    currency: proposal.currency,
    timeline: proposal.timeline,
    terms: proposal.terms,
    status: proposal.status,
    view_count: proposal.view_count,
    first_viewed_at: proposal.first_viewed_at?.toISOString() ?? null,
    accepted_at: proposal.accepted_at?.toISOString() ?? null,
    accepted_by_name: proposal.accepted_by_name,
    created_at: proposal.created_at.toISOString(),
    updated_at: proposal.updated_at.toISOString(),
    ...urls,
  };
}

export function createProposalPingMcpServer(
  pool: Pool,
  user: SafeUser,
  baseUrl: string
): McpServer {
  const server = new McpServer({
    name: 'ProposalPing',
    version: '1.0.0',
  });

  server.registerTool(
    'create_proposal',
    {
      title: 'Create Proposal Draft',
      description:
        'Save a new freelance proposal as a DRAFT in ProposalPing. Important: ProposalPing does NOT generate text—you (Claude) must draft the complete proposal intro, scope (markdown supported), deliverables, timeline, and terms yourself, then pass them as fields here. Returns JSON with the new proposal id, dashboard edit_url, and shareable public_url. Note that the public_url returns 404 until you call publish_proposal.',
      inputSchema: {
        title: z.string().min(1).max(200).describe('Short clear title of the proposal, e.g. "Logo Design for Bloom Cafe".'),
        client_name: z.string().min(1).max(200).describe('Client or company name, e.g. "Riya (Bloom Cafe)".'),
        client_email: z
          .string()
          .email()
          .optional()
          .describe('Optional client email address for reference.'),
        intro: z.string().min(1).describe('Full opening summary / introduction written for the client.'),
        scope: z
          .string()
          .min(1)
          .describe('Detailed scope of work (Markdown headings, lists, and bold text are supported).'),
        deliverables: z.string().min(1).describe('Concrete deliverables the client will receive.'),
        price_amount: z
          .number()
          .nonnegative()
          .describe('Numeric price amount (e.g. 40000 for ₹40,000).'),
        currency: z
          .string()
          .min(3)
          .max(10)
          .optional()
          .describe('3-letter currency code, defaults to "INR". Examples: "INR", "USD", "EUR".'),
        timeline: z.string().min(1).max(200).describe('Estimated duration or schedule, e.g. "2 weeks".'),
        terms: z
          .string()
          .optional()
          .describe('Optional payment schedule, revision limits, and terms.'),
      },
    },
    async (args) => {
      try {
        const proposal = await createProposal(
          pool,
          user.id,
          {
            title: args.title,
            client_name: args.client_name,
            client_email: args.client_email,
            intro: args.intro,
            scope: args.scope,
            deliverables: args.deliverables,
            price_amount: args.price_amount,
            currency: args.currency || 'INR',
            timeline: args.timeline,
            terms: args.terms || '',
            status: 'draft',
          },
          'mcp'
        );

        const urls = buildUrls(baseUrl, proposal);
        return jsonResult({
          id: proposal.id,
          slug: proposal.slug,
          status: proposal.status,
          ...urls,
          message:
            'Draft proposal saved. Share edit_url with the freelancer to review, or call publish_proposal to make public_url live.',
        });
      } catch (err) {
        return errorResult(`Failed to create proposal: ${(err as Error).message}`);
      }
    }
  );

  server.registerTool(
    'publish_proposal',
    {
      title: 'Publish Proposal',
      description:
        'Publish a draft proposal by setting its status to "sent" so its public shareable link goes live for the client. Call this only when the freelancer is ready to share the proposal link.',
      inputSchema: {
        id: z.number().int().positive().describe('Numeric ID of the proposal to publish.'),
      },
    },
    async ({ id }) => {
      try {
        const result = await publishProposal(pool, user.id, id, 'mcp');
        if (!result.proposal) {
          return errorResult(`Proposal #${id} was not found for your account.`);
        }
        if (result.error) {
          return errorResult(result.error);
        }

        const urls = buildUrls(baseUrl, result.proposal);
        return jsonResult({
          id: result.proposal.id,
          title: result.proposal.title,
          status: result.proposal.status,
          ...urls,
          message: result.alreadyLive
            ? 'Proposal is already live.'
            : 'Proposal published! The public_url is now live for the client.',
        });
      } catch (err) {
        return errorResult(`Failed to publish proposal: ${(err as Error).message}`);
      }
    }
  );

  server.registerTool(
    'list_proposals',
    {
      title: 'List Proposals',
      description:
        'List the freelancer’s proposals stored in ProposalPing, optionally filtered by status (draft, sent, viewed, accepted, declined). Returns id, title, client_name, price_amount, currency, status, view_count, and URLs.',
      inputSchema: {
        status: z
          .enum(['draft', 'sent', 'viewed', 'accepted', 'declined'])
          .optional()
          .describe('Optional status filter.'),
      },
    },
    async ({ status }) => {
      try {
        const proposals = await listProposals(pool, user.id, status);
        return jsonResult({
          count: proposals.length,
          proposals: proposals.map((p) => formatProposalSummary(baseUrl, p)),
        });
      } catch (err) {
        return errorResult(`Failed to list proposals: ${(err as Error).message}`);
      }
    }
  );

  server.registerTool(
    'get_proposal',
    {
      title: 'Get Proposal Details',
      description:
        'Fetch the full stored content and metadata of a single proposal by its numeric ID, including intro, scope, deliverables, price, timeline, terms, status, and view/acceptance info.',
      inputSchema: {
        id: z.number().int().positive().describe('Numeric ID of the proposal.'),
      },
    },
    async ({ id }) => {
      try {
        const proposal = await getProposalById(pool, user.id, id);
        if (!proposal) {
          return errorResult(`Proposal #${id} was not found for your account.`);
        }
        return jsonResult(formatProposalFull(baseUrl, proposal));
      } catch (err) {
        return errorResult(`Failed to fetch proposal: ${(err as Error).message}`);
      }
    }
  );

  server.registerTool(
    'update_proposal',
    {
      title: 'Update Proposal',
      description:
        'Partially update one or more fields of an existing proposal (title, client_name, client_email, intro, scope, deliverables, price_amount, currency, timeline, terms) and record an "edited" event in its timeline. Only pass the fields you want to change.',
      inputSchema: {
        id: z.number().int().positive().describe('Numeric ID of the proposal to update.'),
        title: z.string().min(1).max(200).optional().describe('Updated proposal title.'),
        client_name: z.string().min(1).max(200).optional().describe('Updated client name.'),
        client_email: z
          .string()
          .email()
          .nullable()
          .optional()
          .describe('Updated client email, or null to clear it.'),
        intro: z.string().optional().describe('Updated intro text.'),
        scope: z.string().optional().describe('Updated scope of work (Markdown allowed).'),
        deliverables: z.string().optional().describe('Updated deliverables.'),
        price_amount: z.number().nonnegative().optional().describe('Updated numeric price.'),
        currency: z.string().min(3).max(10).optional().describe('Updated 3-letter currency code.'),
        timeline: z.string().min(1).max(200).optional().describe('Updated timeline.'),
        terms: z.string().optional().describe('Updated terms.'),
      },
    },
    async ({ id, ...fields }) => {
      try {
        const hasAnyField = Object.values(fields).some((v) => v !== undefined);
        if (!hasAnyField) {
          return errorResult('Provide at least one field to update.');
        }

        const updated = await updateProposal(pool, user.id, id, fields, 'mcp');
        if (!updated) {
          return errorResult(`Proposal #${id} was not found for your account.`);
        }

        return jsonResult({
          ...formatProposalFull(baseUrl, updated),
          message: 'Proposal updated and logged in activity timeline.',
        });
      } catch (err) {
        return errorResult(`Failed to update proposal: ${(err as Error).message}`);
      }
    }
  );

  server.registerTool(
    'get_proposal_status',
    {
      title: 'Get Proposal Status & Activity',
      description:
        'Check tracking status for a proposal: current status, total view_count, first_viewed_at, accepted_at, accepted_by_name, and a chronological timeline of events (created, edited, published, viewed, accepted, declined).',
      inputSchema: {
        id: z.number().int().positive().describe('Numeric ID of the proposal.'),
      },
    },
    async ({ id }) => {
      try {
        const proposal = await getProposalById(pool, user.id, id);
        if (!proposal) {
          return errorResult(`Proposal #${id} was not found for your account.`);
        }

        const events = await getProposalEvents(pool, proposal.id);
        const urls = buildUrls(baseUrl, proposal);

        return jsonResult({
          id: proposal.id,
          title: proposal.title,
          client_name: proposal.client_name,
          status: proposal.status,
          view_count: proposal.view_count,
          first_viewed_at: proposal.first_viewed_at?.toISOString() ?? null,
          accepted_at: proposal.accepted_at?.toISOString() ?? null,
          accepted_by_name: proposal.accepted_by_name,
          ...urls,
          events: events.map((ev) => ({
            type: ev.type,
            meta: ev.meta,
            created_at: ev.created_at.toISOString(),
          })),
        });
      } catch (err) {
        return errorResult(`Failed to get proposal status: ${(err as Error).message}`);
      }
    }
  );

  return server;
}
