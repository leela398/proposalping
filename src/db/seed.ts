import bcrypt from 'bcrypt';
import { Pool } from 'pg';
import { countUsers, createUser } from './users.js';
import { generateMcpToken, generateSlug } from '../utils/tokens.js';

export const DEMO_EMAIL = 'demo@proposalping.app';
export const DEMO_PASSWORD = 'Demo@12345';

export async function seedIfEmpty(pool: Pool, demoMcpToken?: string): Promise<void> {
  const total = await countUsers(pool);
  if (total > 0) {
    return;
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const isUrlSafeToken = Boolean(demoMcpToken && /^[A-Za-z0-9_-]{32,}$/.test(demoMcpToken));
  const token = isUrlSafeToken ? demoMcpToken! : generateMcpToken();

  const demoUser = await createUser(pool, {
    email: DEMO_EMAIL,
    passwordHash,
    name: 'Demo Freelancer',
    mcpToken: token,
  });

  if (!demoMcpToken) {
    console.log(`[seed] Created demo user (${DEMO_EMAIL}) with generated MCP token: ${token}`);
  } else {
    console.log(`[seed] Created demo user (${DEMO_EMAIL}) using DEMO_MCP_TOKEN from env.`);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Sample 1: Sent proposal
    const slug1 = generateSlug(10);
    const res1 = await client.query(
      `INSERT INTO proposals (
        user_id, slug, title, client_name, client_email, intro, scope,
        deliverables, price_amount, currency, timeline, terms, status, view_count
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'sent', 0)
      RETURNING id`,
      [
        demoUser.id,
        slug1,
        'Brand Identity & Logo System for Bloom Cafe',
        'Riya Sharma (Bloom Cafe)',
        'riya@bloomcafe.in',
        'Hi Riya, thank you for reaching out about crafting a warm, memorable identity for Bloom Cafe. Below is a tailored plan to take your brand from initial concept sketches to print-ready packaging assets.',
        '## Phase 1: Discovery & Moodboard\n- Brand personality workshop & competitor audit\n- 2 distinct visual direction moodboards\n\n## Phase 2: Logo & Visual System\n- 3 primary logo concepts with bespoke typography\n- 2 rounds of refinements on the chosen direction\n- Color palette and font pairing guide',
        '- Primary, stacked, and monochrome logo marks (SVG, PNG, PDF)\n- Mini brand style guide (colors, typography, clear-space rules)\n- Coffee cup sleeve & takeaway bag mockup templates',
        40000,
        'INR',
        '2 weeks',
        '50% advance to kick off; 50% upon final file handover. Includes up to 2 rounds of revisions.',
      ]
    );
    const p1Id = Number(res1.rows[0].id);
    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta) VALUES ($1, 'created', $2::jsonb), ($1, 'published', $2::jsonb)`,
      [p1Id, JSON.stringify({ source: 'seed' })]
    );

    // Sample 2: Accepted proposal
    const slug2 = generateSlug(10);
    const res2 = await client.query(
      `INSERT INTO proposals (
        user_id, slug, title, client_name, client_email, intro, scope,
        deliverables, price_amount, currency, timeline, terms, status,
        view_count, first_viewed_at, accepted_at, accepted_by_name
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'accepted',
        3, NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 day', $13
      )
      RETURNING id`,
      [
        demoUser.id,
        slug2,
        'Website Redesign for Green Leaf Organics',
        'Aarav Mehta (Green Leaf Organics)',
        'aarav@greenleaforganics.co',
        'Hi Aarav, excited to partner with Green Leaf Organics on a fast, mobile-first storefront refresh focused on higher product discovery and clean storytelling.',
        '## Scope of Work\n- UX audit of current product & farm-story pages\n- Responsive Figma design system for Home, Catalog, Product, and About pages\n- Production frontend build with semantic HTML, accessible contrast, and Core Web Vitals optimization',
        '- Responsive UI kit & interactive prototype\n- 5 redesigned core page templates\n- SEO metadata checklist and launch QA report',
        85000,
        'INR',
        '3 weeks',
        '40% deposit on acceptance, 40% on staging approval, 20% at launch.',
        'Aarav Mehta',
      ]
    );
    const p2Id = Number(res2.rows[0].id);
    await client.query(
      `INSERT INTO proposal_events (proposal_id, type, meta, created_at) VALUES
        ($1, 'created', '{"source":"seed"}'::jsonb, NOW() - INTERVAL '3 days'),
        ($1, 'published', '{"source":"seed"}'::jsonb, NOW() - INTERVAL '3 days'),
        ($1, 'viewed', '{"source":"seed"}'::jsonb, NOW() - INTERVAL '2 days'),
        ($1, 'accepted', '{"accepted_by_name":"Aarav Mehta","source":"seed"}'::jsonb, NOW() - INTERVAL '1 day')`,
      [p2Id]
    );

    await client.query('COMMIT');
    console.log('[seed] Seeded 2 sample proposals for demo user.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
