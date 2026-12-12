import dotenv from 'dotenv';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { closePool, initPool } from '../src/db/pool.js';

dotenv.config();

interface TestResult {
  name: string;
  passed: boolean;
  detail?: string;
}

const results: TestResult[] = [];

function record(name: string, passed: boolean, detail?: string) {
  results.push({ name, passed, detail });
  const tag = passed ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${name}${detail ? ` — ${detail}` : ''}`);
}

function parseTextJson(result: { content?: Array<{ type: string; text?: string }> }) {
  const first = result.content?.[0];
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('Expected text content in tool response');
  }
  return JSON.parse(first.text);
}

async function main() {
  const port = process.env.PORT || '3000';
  const baseUrl = (process.env.TEST_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const token = process.argv[2] || process.env.DEMO_MCP_TOKEN;

  if (!token) {
    console.error('Missing MCP token. Pass as argv[2] or set DEMO_MCP_TOKEN in .env');
    process.exit(1);
  }

  const mcpUrl = `${baseUrl}/mcp/${token}`;
  console.log(`Testing MCP endpoint: ${mcpUrl}\n`);

  // 1. /health check
  try {
    const res = await fetch(`${baseUrl}/health`);
    const body = (await res.json()) as { ok?: boolean };
    record('GET /health returns 200 ok', res.status === 200 && body.ok === true, `status=${res.status}`);
  } catch (err) {
    record('GET /health returns 200 ok', false, (err as Error).message);
  }

  // 2. Reject unknown token with 401
  try {
    const res = await fetch(`${baseUrl}/mcp/invalid_unknown_token_1234567890123456`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    record('Unknown token rejected with 401', res.status === 401, `status=${res.status}`);
  } catch (err) {
    record('Unknown token rejected with 401', false, (err as Error).message);
  }

  // 3. GET returns 405 JSON-RPC error in stateless mode
  try {
    const res = await fetch(mcpUrl, { method: 'GET' });
    const body = (await res.json()) as { error?: { code?: number } };
    record(
      'GET /mcp/:token returns 405 JSON-RPC error',
      res.status === 405 && typeof body.error?.code === 'number',
      `status=${res.status}`
    );
  } catch (err) {
    record('GET /mcp/:token returns 405 JSON-RPC error', false, (err as Error).message);
  }

  // 4. DELETE returns 405 JSON-RPC error in stateless mode
  try {
    const res = await fetch(mcpUrl, { method: 'DELETE' });
    const body = (await res.json()) as { error?: { code?: number } };
    record(
      'DELETE /mcp/:token returns 405 JSON-RPC error',
      res.status === 405 && typeof body.error?.code === 'number',
      `status=${res.status}`
    );
  } catch (err) {
    record('DELETE /mcp/:token returns 405 JSON-RPC error', false, (err as Error).message);
  }

  // Connect MCP Client over StreamableHTTPClientTransport
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl));
  const client = new Client({ name: 'proposalping-test-client', version: '1.0.0' });

  let createdId: number | null = null;

  try {
    await client.connect(transport);
    record('MCP Client connect & initialize', true);

    // 5. listTools
    const toolsRes = await client.listTools();
    const expectedTools = [
      'create_proposal',
      'publish_proposal',
      'list_proposals',
      'get_proposal',
      'update_proposal',
      'get_proposal_status',
    ];
    const actualNames = toolsRes.tools.map((t) => t.name);
    const allPresent = expectedTools.every((name) => actualNames.includes(name));
    record(
      'tools/list returns all 6 expected tools',
      allPresent && actualNames.length === 6,
      actualNames.join(', ')
    );

    // 6. create_proposal
    const createRes = await client.callTool({
      name: 'create_proposal',
      arguments: {
        title: 'MCP Test Logo Proposal',
        client_name: 'Test Client Co',
        client_email: 'client@example.com',
        intro: 'Intro written by test client.',
        scope: '## Scope\n- Concept exploration\n- Final vector files',
        deliverables: 'SVG, PNG, Brand sheet',
        price_amount: 45000,
        currency: 'INR',
        timeline: '2 weeks',
        terms: '50% upfront, 50% on delivery.',
      },
    });
    const createdJson = parseTextJson(createRes as { content?: Array<{ type: string; text?: string }> });
    createdId = Number(createdJson.id);
    record(
      'create_proposal creates draft with edit_url and public_url',
      !createRes.isError &&
        createdId > 0 &&
        createdJson.status === 'draft' &&
        typeof createdJson.edit_url === 'string' &&
        typeof createdJson.public_url === 'string',
      `id=${createdId}`
    );

    // 7. list_proposals
    const listRes = await client.callTool({
      name: 'list_proposals',
      arguments: { status: 'draft' },
    });
    const listJson = parseTextJson(listRes as { content?: Array<{ type: string; text?: string }> });
    const foundInList = Array.isArray(listJson.proposals)
      ? listJson.proposals.some((p: { id: number }) => p.id === createdId)
      : false;
    record('list_proposals includes created draft', !listRes.isError && foundInList);

    // 8. get_proposal
    const getRes = await client.callTool({
      name: 'get_proposal',
      arguments: { id: createdId },
    });
    const getJson = parseTextJson(getRes as { content?: Array<{ type: string; text?: string }> });
    record(
      'get_proposal returns full proposal fields',
      !getRes.isError &&
        getJson.id === createdId &&
        getJson.title === 'MCP Test Logo Proposal' &&
        getJson.price_amount === 45000
    );

    // 9. update_proposal
    const updateRes = await client.callTool({
      name: 'update_proposal',
      arguments: {
        id: createdId,
        price_amount: 39000,
        timeline: '10 business days',
      },
    });
    const updateJson = parseTextJson(updateRes as { content?: Array<{ type: string; text?: string }> });
    record(
      'update_proposal partially updates fields',
      !updateRes.isError &&
        updateJson.price_amount === 39000 &&
        updateJson.timeline === '10 business days'
    );

    // 10. publish_proposal
    const pubRes = await client.callTool({
      name: 'publish_proposal',
      arguments: { id: createdId },
    });
    const pubJson = parseTextJson(pubRes as { content?: Array<{ type: string; text?: string }> });
    record(
      'publish_proposal sets status to sent',
      !pubRes.isError && pubJson.status === 'sent'
    );

    // 11. get_proposal_status
    const statusRes = await client.callTool({
      name: 'get_proposal_status',
      arguments: { id: createdId },
    });
    const statusJson = parseTextJson(statusRes as { content?: Array<{ type: string; text?: string }> });
    const eventTypes = Array.isArray(statusJson.events)
      ? statusJson.events.map((e: { type: string }) => e.type)
      : [];
    record(
      'get_proposal_status returns status & event timeline',
      !statusRes.isError &&
        statusJson.status === 'sent' &&
        eventTypes.includes('created') &&
        eventTypes.includes('edited') &&
        eventTypes.includes('published'),
      `events=${eventTypes.join(',')}`
    );

    // 12. Error handling for non-existent proposal ID
    const missingRes = await client.callTool({
      name: 'get_proposal',
      arguments: { id: 99999999 },
    });
    record('get_proposal returns isError=true for missing ID', missingRes.isError === true);
  } finally {
    await transport.close().catch(() => undefined);

    // Clean up test proposal if DATABASE_URL is configured and --keep was not passed
    if (createdId && process.env.DATABASE_URL && !process.argv.includes('--keep')) {
      try {
        const pool = await initPool(
          process.env.DATABASE_URL,
          process.env.NODE_ENV === 'production'
        );
        await pool.query('DELETE FROM proposals WHERE id = $1', [createdId]);
        await closePool();
        console.log(`\nCleaned up temporary test proposal #${createdId}.`);
      } catch {
        // Ignore cleanup failure if DB unreachable from script context
      }
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  console.log(`\nSummary: ${passedCount}/${results.length} passed, ${failedCount} failed.`);

  if (failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
