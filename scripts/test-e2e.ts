import dotenv from 'dotenv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { closePool, initPool } from '../src/db/pool.js';

dotenv.config();

interface Check {
  name: string;
  passed: boolean;
  detail?: string;
}

const checks: Check[] = [];

function record(name: string, passed: boolean, detail?: string) {
  checks.push({ name, passed, detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function extractCookies(res: Response, existing: Map<string, string>) {
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0];
    const eq = firstPart.indexOf('=');
    if (eq > 0) {
      existing.set(firstPart.slice(0, eq).trim(), firstPart.slice(eq + 1).trim());
    }
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractCsrf(html: string): string {
  const m = html.match(/name="_csrf"\s+value="([^"]+)"/);
  return m ? m[1] : '';
}

async function main() {
  const port = process.env.PORT || '3000';
  const baseUrl = `http://localhost:${port}`;
  const token = process.env.DEMO_MCP_TOKEN;
  if (!token) {
    throw new Error('DEMO_MCP_TOKEN is required in .env');
  }

  // 1. Public landing/auth pages
  const landingRes = await fetch(`${baseUrl}/`);
  const landingHtml = await landingRes.text();
  record('GET / returns 200 with ProposalPing branding', landingRes.status === 200 && landingHtml.includes('ProposalPing'));

  const unauthAppRes = await fetch(`${baseUrl}/app`, { redirect: 'manual' });
  record('Unauthenticated GET /app redirects to /login', unauthAppRes.status === 302 && unauthAppRes.headers.get('location') === '/login');

  // 2. Create draft proposal via MCP
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp/${token}`));
  const mcp = new Client({ name: 'e2e-client', version: '1.0.0' });
  let createdId: number | null = null;
  let slug = '';

  try {
    await mcp.connect(transport);
    const createRes = await mcp.callTool({
      name: 'create_proposal',
      arguments: {
        title: 'E2E Cafe Branding Proposal',
        client_name: 'Riya at Bloom Cafe',
        client_email: 'riya@bloomcafe.in',
        intro: 'Excited to design your new cafe identity.',
        scope: '## Design\n- 3 logo concepts\n- Color & type system',
        deliverables: 'Vector logo files and brand sheet',
        price_amount: 40000,
        currency: 'INR',
        timeline: '2 weeks',
        terms: '50% upfront, 50% on handover.',
      },
    });
    const text = (createRes.content as Array<{ text: string }>)[0].text;
    const json = JSON.parse(text);
    createdId = Number(json.id);
    slug = String(json.public_url).split('/p/')[1];
    record('Create proposal via MCP', !createRes.isError && createdId > 0 && slug.length === 10, `id=${createdId}, slug=${slug}`);
  } finally {
    await transport.close().catch(() => undefined);
  }

  try {
    // 3. Draft proposal returns 404 publicly
    const draftPublicRes = await fetch(`${baseUrl}/p/${slug}`);
    record('Draft /p/:slug returns 404', draftPublicRes.status === 404);

    // 4. Freelancer logs in
    const ownerCookies = new Map<string, string>();
    const loginRes = await fetch(`${baseUrl}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        email: 'demo@proposalping.app',
        password: 'Demo@12345',
      }),
    });
    extractCookies(loginRes, ownerCookies);
    record('POST /login succeeds and sets session cookie', loginRes.status === 302 && ownerCookies.has('proposalping.sid'));

    // 5. Appears in dashboard
    const dashRes = await fetch(`${baseUrl}/app`, {
      headers: { Cookie: cookieHeader(ownerCookies) },
    });
    const dashHtml = await dashRes.text();
    record(
      'Dashboard /app shows MCP-created proposal & Connect Claude panel',
      dashRes.status === 200 &&
        dashHtml.includes('E2E Cafe Branding Proposal') &&
        dashHtml.includes(`/mcp/${token}`)
    );

    // 6. Open edit page & edit
    const editGetRes = await fetch(`${baseUrl}/app/proposals/${createdId}`, {
      headers: { Cookie: cookieHeader(ownerCookies) },
    });
    const editHtml = await editGetRes.text();
    const csrf = extractCsrf(editHtml);
    record('Edit page renders with CSRF token and live preview', editGetRes.status === 200 && csrf.length > 10 && editHtml.includes('Live Public Preview'));

    const editPostRes = await fetch(`${baseUrl}/app/proposals/${createdId}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Cookie: cookieHeader(ownerCookies),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        _csrf: csrf,
        title: 'E2E Cafe Branding Proposal (Updated)',
        client_name: 'Riya at Bloom Cafe',
        client_email: 'riya@bloomcafe.in',
        price_amount: '42000',
        currency: 'INR',
        timeline: '2 weeks',
        intro: 'Updated intro from dashboard.',
        scope: '## Design\n- 3 logo concepts\n- Packaging mockups',
        deliverables: 'Vector logo files and brand sheet',
        terms: '50% upfront, 50% on handover.',
      }),
    });
    record('Edit form saves updated fields', editPostRes.status === 302);

    // 7. Publish from dashboard
    const pubPostRes = await fetch(`${baseUrl}/app/proposals/${createdId}/publish`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Cookie: cookieHeader(ownerCookies),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ _csrf: csrf }),
    });
    record('Publish proposal from dashboard redirects', pubPostRes.status === 302);

    // 8. Owner views public link -> view_count must NOT increment
    const ownerPublicRes = await fetch(`${baseUrl}/p/${slug}`, {
      headers: { Cookie: cookieHeader(ownerCookies) },
    });
    const ownerPublicHtml = await ownerPublicRes.text();
    record('Owner can view published /p/:slug', ownerPublicRes.status === 200 && ownerPublicHtml.includes('E2E Cafe Branding Proposal (Updated)'));

    // 9. Private client opens public link -> view_count increments to 1
    const clientCookies = new Map<string, string>();
    const clientView1 = await fetch(`${baseUrl}/p/${slug}`);
    extractCookies(clientView1, clientCookies);
    const clientView1Html = await clientView1.text();
    record(
      'Private visitor opens /p/:slug & receives 30m dedupe cookie',
      clientView1.status === 200 &&
        clientView1Html.includes('Accept Proposal') &&
        clientCookies.has(`pp_v_${slug}`)
    );

    // 10. Repeat visit with dedupe cookie -> view_count stays 1
    const clientView2 = await fetch(`${baseUrl}/p/${slug}`, {
      headers: { Cookie: cookieHeader(clientCookies) },
    });
    record('Repeat private visit returns 200', clientView2.status === 200);

    // Verify view_count === 1 via edit page or MCP
    const afterViewEdit = await fetch(`${baseUrl}/app/proposals/${createdId}`, {
      headers: { Cookie: cookieHeader(ownerCookies) },
    });
    const afterViewHtml = await afterViewEdit.text();
    record(
      'Owner view ignored & client repeat view deduped (Views: 1)',
      afterViewHtml.includes('Views: <strong>1</strong>') && afterViewHtml.includes('badge-viewed')
    );

    // 11. Client accepts proposal
    const acceptRes = await fetch(`${baseUrl}/p/${slug}/accept`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        accepted_by_name: 'Riya Sharma',
        confirm: 'on',
      }),
    });
    record('Client accepts proposal (303 redirect)', acceptRes.status === 303);

    const acceptedPublicRes = await fetch(`${baseUrl}/p/${slug}`);
    const acceptedPublicHtml = await acceptedPublicRes.text();
    record(
      'Accepted public page shows confirmation & is read-only',
      acceptedPublicRes.status === 200 &&
        acceptedPublicHtml.includes('Proposal Accepted') &&
        acceptedPublicHtml.includes('Riya Sharma') &&
        !acceptedPublicHtml.includes('name="accepted_by_name"')
    );

    // 12. Dashboard reflects accepted status
    const finalDashRes = await fetch(`${baseUrl}/app?status=accepted`, {
      headers: { Cookie: cookieHeader(ownerCookies) },
    });
    const finalDashHtml = await finalDashRes.text();
    record(
      'Dashboard accepted filter shows newly accepted proposal',
      finalDashRes.status === 200 && finalDashHtml.includes('E2E Cafe Branding Proposal (Updated)')
    );
  } finally {
    if (createdId && process.env.DATABASE_URL) {
      const pool = await initPool(process.env.DATABASE_URL, process.env.NODE_ENV === 'production');
      await pool.query('DELETE FROM proposals WHERE id = $1', [createdId]);
      await closePool();
      console.log(`\nCleaned up temporary E2E proposal #${createdId}.`);
    }
  }

  const passed = checks.filter((c) => c.passed).length;
  const failed = checks.length - passed;
  console.log(`\nE2E Summary: ${passed}/${checks.length} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('E2E test crashed:', err);
  process.exit(1);
});
