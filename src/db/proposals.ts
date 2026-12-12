import { Pool } from 'pg';
import { Proposal, ProposalEvent, ProposalEventType, ProposalStatus } from './types.js';
import { generateSlug } from '../utils/tokens.js';

export interface CreateProposalInput {
  title: string;
  client_name: string;
  client_email?: string | null;
  intro: string;
  scope: string;
  deliverables: string;
  price_amount: number;
  currency?: string;
  timeline: string;
  terms?: string;
  status?: ProposalStatus;
}

export interface UpdateProposalInput {
  title?: string;
  client_name?: string;
  client_email?: string | null;
  intro?: string;
  scope?: string;
  deliverables?: string;
  price_amount?: number;
  currency?: string;
  timeline?: string;
  terms?: string;
}

function mapProposal(row: Record<string, unknown>): Proposal {
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    slug: String(row.slug),
    title: String(row.title),
    client_name: String(row.client_name),
    client_email: row.client_email ? String(row.client_email) : null,
    intro: String(row.intro ?? ''),
    scope: String(row.scope ?? ''),
    deliverables: String(row.deliverables ?? ''),
    price_amount: Number(row.price_amount),
    currency: String(row.currency ?? 'INR'),
    timeline: String(row.timeline ?? ''),
    terms: String(row.terms ?? ''),
    status: String(row.status) as ProposalStatus,
    view_count: Number(row.view_count ?? 0),
    first_viewed_at: row.first_viewed_at
      ? new Date(row.first_viewed_at as string | Date)
      : null,
    accepted_at: row.accepted_at ? new Date(row.accepted_at as string | Date) : null,
    accepted_by_name: row.accepted_by_name ? String(row.accepted_by_name) : null,
    created_at: new Date(row.created_at as string | Date),
    updated_at: new Date(row.updated_at as string | Date),
  };
}

function mapEvent(row: Record<string, unknown>): ProposalEvent {
  return {
    id: Number(row.id),
    proposal_id: Number(row.proposal_id),
    type: String(row.type) as ProposalEventType,
    meta: (row.meta as Record<string, unknown>) || {},
    created_at: new Date(row.created_at as string | Date),
  };
}

export async function createProposal(
  pool: Pool,
  userId: number,
  input: CreateProposalInput,
  source: 'mcp' | 'web' | 'seed' = 'mcp'
): Promise<Proposal> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let inserted: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = generateSlug(10);
      try {
        const res = await client.query(
          `INSERT INTO proposals (
            user_id, slug, title, client_name, client_email, intro, scope,
            deliverables, price_amount, currency, timeline, terms, status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          RETURNING *`,
          [
            userId,
            slug,
            input.title.trim(),
            input.client_name.trim(),
            input.client_email?.trim() || null,
            input.intro ?? '',
            input.scope ?? '',
            input.deliverables ?? '',
            input.price_amount,
            (input.currency || 'INR').trim().toUpperCase(),
            input.timeline.trim(),
            input.terms ?? '',
            input.status ?? 'draft',
          ]
        );
        inserted = res.rows[0];
        break;
      } catch (err: unknown) {
        const pgErr = err as { code?: string; constraint?: string };
        if (pgErr.code === '23505' && pgErr.constraint?.includes('slug') && attempt < 4) {
          continue;
        }
        throw err;
      }
    }

    if (!inserted) {
      throw new Error('Failed to generate unique proposal slug.');
    }

    const proposal = mapProposal(inserted);
    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [proposal.id, 'created', JSON.stringify({ source })]
    );

    await client.query('COMMIT');
    return proposal;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function listProposals(
  pool: Pool,
  userId: number,
  status?: ProposalStatus
): Promise<Proposal[]> {
  if (status) {
    const res = await pool.query(
      `SELECT * FROM proposals WHERE user_id = $1 AND status = $2 ORDER BY created_at DESC, id DESC`,
      [userId, status]
    );
    return res.rows.map(mapProposal);
  }
  const res = await pool.query(
    `SELECT * FROM proposals WHERE user_id = $1 ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  return res.rows.map(mapProposal);
}

export async function getProposalById(
  pool: Pool,
  userId: number,
  proposalId: number
): Promise<Proposal | null> {
  const res = await pool.query(
    `SELECT * FROM proposals WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [proposalId, userId]
  );
  if (res.rowCount === 0) return null;
  return mapProposal(res.rows[0]);
}

export async function getProposalBySlug(pool: Pool, slug: string): Promise<Proposal | null> {
  const res = await pool.query(`SELECT * FROM proposals WHERE slug = $1 LIMIT 1`, [slug]);
  if (res.rowCount === 0) return null;
  return mapProposal(res.rows[0]);
}

export interface ProposalWithAuthor extends Proposal {
  author_name: string;
  author_email: string;
}

export async function getProposalWithAuthorBySlug(
  pool: Pool,
  slug: string
): Promise<ProposalWithAuthor | null> {
  const res = await pool.query(
    `SELECT p.*, u.name AS author_name, u.email AS author_email
     FROM proposals p
     JOIN users u ON u.id = p.user_id
     WHERE p.slug = $1
     LIMIT 1`,
    [slug]
  );
  if (res.rowCount === 0) return null;
  const row = res.rows[0];
  return {
    ...mapProposal(row),
    author_name: String(row.author_name),
    author_email: String(row.author_email),
  };
}

export async function getProposalEvents(
  pool: Pool,
  proposalId: number
): Promise<ProposalEvent[]> {
  const res = await pool.query(
    `SELECT * FROM proposal_events WHERE proposal_id = $1 ORDER BY created_at DESC, id DESC`,
    [proposalId]
  );
  return res.rows.map(mapEvent);
}

export async function updateProposal(
  pool: Pool,
  userId: number,
  proposalId: number,
  input: UpdateProposalInput,
  source: 'mcp' | 'web' = 'mcp'
): Promise<Proposal | null> {
  const assignments: string[] = [];
  const values: unknown[] = [];
  const changedFields: string[] = [];

  const pushField = (column: string, fieldName: string, value: unknown) => {
    values.push(value);
    assignments.push(`${column} = $${values.length}`);
    changedFields.push(fieldName);
  };

  if (input.title !== undefined) pushField('title', 'title', input.title.trim());
  if (input.client_name !== undefined)
    pushField('client_name', 'client_name', input.client_name.trim());
  if (input.client_email !== undefined)
    pushField('client_email', 'client_email', input.client_email?.trim() || null);
  if (input.intro !== undefined) pushField('intro', 'intro', input.intro);
  if (input.scope !== undefined) pushField('scope', 'scope', input.scope);
  if (input.deliverables !== undefined)
    pushField('deliverables', 'deliverables', input.deliverables);
  if (input.price_amount !== undefined)
    pushField('price_amount', 'price_amount', input.price_amount);
  if (input.currency !== undefined)
    pushField('currency', 'currency', input.currency.trim().toUpperCase());
  if (input.timeline !== undefined) pushField('timeline', 'timeline', input.timeline.trim());
  if (input.terms !== undefined) pushField('terms', 'terms', input.terms);

  if (assignments.length === 0) {
    return getProposalById(pool, userId, proposalId);
  }

  assignments.push('updated_at = NOW()');
  values.push(proposalId);
  const idParam = `$${values.length}`;
  values.push(userId);
  const userIdParam = `$${values.length}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `UPDATE proposals SET ${assignments.join(', ')}
       WHERE id = ${idParam} AND user_id = ${userIdParam}
       RETURNING *`,
      values
    );

    if (res.rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [proposalId, 'edited', JSON.stringify({ source, fields: changedFields })]
    );

    await client.query('COMMIT');
    return mapProposal(res.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function publishProposal(
  pool: Pool,
  userId: number,
  proposalId: number,
  source: 'mcp' | 'web' = 'mcp'
): Promise<{ proposal: Proposal | null; error?: string; alreadyLive?: boolean }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT * FROM proposals WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [proposalId, userId]
    );
    if (existingRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return { proposal: null };
    }

    const existing = mapProposal(existingRes.rows[0]);
    if (existing.status === 'accepted' || existing.status === 'declined') {
      await client.query('ROLLBACK');
      return {
        proposal: existing,
        error: `Cannot publish a proposal that is already ${existing.status}.`,
      };
    }

    if (existing.status === 'sent' || existing.status === 'viewed') {
      await client.query('COMMIT');
      return { proposal: existing, alreadyLive: true };
    }

    const updateRes = await client.query(
      `UPDATE proposals SET status = 'sent', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 RETURNING *`,
      [proposalId, userId]
    );

    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [proposalId, 'published', JSON.stringify({ source })]
    );

    await client.query('COMMIT');
    return { proposal: mapProposal(updateRes.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function unpublishProposal(
  pool: Pool,
  userId: number,
  proposalId: number
): Promise<{ proposal: Proposal | null; error?: string }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT * FROM proposals WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [proposalId, userId]
    );
    if (existingRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return { proposal: null };
    }

    const existing = mapProposal(existingRes.rows[0]);
    if (existing.status === 'accepted' || existing.status === 'declined') {
      await client.query('ROLLBACK');
      return {
        proposal: existing,
        error: `Cannot unpublish a proposal that is already ${existing.status}.`,
      };
    }

    if (existing.status === 'draft') {
      await client.query('COMMIT');
      return { proposal: existing };
    }

    const updateRes = await client.query(
      `UPDATE proposals SET status = 'draft', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 RETURNING *`,
      [proposalId, userId]
    );

    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [proposalId, 'edited', JSON.stringify({ source: 'web', action: 'unpublished' })]
    );

    await client.query('COMMIT');
    return { proposal: mapProposal(updateRes.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteProposal(
  pool: Pool,
  userId: number,
  proposalId: number
): Promise<boolean> {
  const res = await pool.query(`DELETE FROM proposals WHERE id = $1 AND user_id = $2`, [
    proposalId,
    userId,
  ]);
  return (res.rowCount ?? 0) > 0;
}

export async function recordPublicView(
  pool: Pool,
  proposalId: number,
  meta: Record<string, unknown> = {}
): Promise<Proposal | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `UPDATE proposals
       SET view_count = view_count + 1,
           first_viewed_at = COALESCE(first_viewed_at, NOW()),
           status = CASE WHEN status = 'sent' THEN 'viewed' ELSE status END,
           updated_at = NOW()
       WHERE id = $1 AND status IN ('sent', 'viewed')
       RETURNING *`,
      [proposalId]
    );

    if (res.rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }

    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [proposalId, 'viewed', JSON.stringify(meta)]
    );

    await client.query('COMMIT');
    return mapProposal(res.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function acceptProposalBySlug(
  pool: Pool,
  slug: string,
  acceptedByName: string
): Promise<{ proposal: Proposal | null; error?: string }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT * FROM proposals WHERE slug = $1 FOR UPDATE`,
      [slug]
    );
    if (existingRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return { proposal: null };
    }

    const existing = mapProposal(existingRes.rows[0]);
    if (existing.status === 'draft') {
      await client.query('ROLLBACK');
      return { proposal: null };
    }
    if (existing.status === 'accepted') {
      await client.query('ROLLBACK');
      return { proposal: existing, error: 'This proposal has already been accepted.' };
    }
    if (existing.status === 'declined') {
      await client.query('ROLLBACK');
      return { proposal: existing, error: 'This proposal was already declined.' };
    }

    const res = await client.query(
      `UPDATE proposals
       SET status = 'accepted',
           accepted_at = NOW(),
           accepted_by_name = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [existing.id, acceptedByName.trim()]
    );

    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [existing.id, 'accepted', JSON.stringify({ accepted_by_name: acceptedByName.trim() })]
    );

    await client.query('COMMIT');
    return { proposal: mapProposal(res.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function declineProposalBySlug(
  pool: Pool,
  slug: string,
  note?: string
): Promise<{ proposal: Proposal | null; error?: string }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT * FROM proposals WHERE slug = $1 FOR UPDATE`,
      [slug]
    );
    if (existingRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return { proposal: null };
    }

    const existing = mapProposal(existingRes.rows[0]);
    if (existing.status === 'draft') {
      await client.query('ROLLBACK');
      return { proposal: null };
    }
    if (existing.status === 'accepted') {
      await client.query('ROLLBACK');
      return { proposal: existing, error: 'This proposal has already been accepted.' };
    }
    if (existing.status === 'declined') {
      await client.query('ROLLBACK');
      return { proposal: existing, error: 'This proposal was already declined.' };
    }

    const res = await client.query(
      `UPDATE proposals
       SET status = 'declined',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [existing.id]
    );

    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, $2, $3::jsonb)`,
      [existing.id, 'declined', JSON.stringify(note ? { note: note.trim() } : {})]
    );

    await client.query('COMMIT');
    return { proposal: mapProposal(res.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
